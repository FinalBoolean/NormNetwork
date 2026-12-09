import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { createSession, SESSION_COOKIE } from "../src/features/auth/sessions.js";
import { timeAgo } from "../src/features/threads/queries.js";
import { PHOTO_URL } from "../src/features/profile/photo.js";
import type { ThreadDetailData, ThreadListData } from "../src/features/threads/threads.js";
import { createTestDatabase } from "./helpers/db.js";

test("public threads", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  async function account(
    username: string,
    options: { profile?: boolean; visibility?: "campus" | "friends" | "private" } = {},
  ) {
    const user = await db
      .insertInto("users")
      .values({ username, email: `${username}@charlotte.edu`, password_hash: "unused" })
      .returningAll()
      .executeTakeFirstOrThrow();
    const { token } = await createSession(db, user.id);
    const profile =
      options.profile === false
        ? null
        : await db
            .insertInto("profiles")
            .values({
              user_id: user.id,
              age: 20,
              class: "Junior",
              gender: "Other",
              major: "Computer Science",
              visibility: options.visibility ?? "campus",
              // Uploaded photo; the image itself isn't needed for these tests.
              profile_picture: username === "thread_external" ? "https://example.test/photo.png" : PHOTO_URL,
            })
            .returningAll()
            .executeTakeFirstOrThrow();
    return { user, profile, cookie: `${SESSION_COOKIE}=${token}` };
  }

  const author = await account("thread_author");
  const replier = await account("thread_replier");
  const hidden = await account("thread_hidden", { visibility: "private" });
  const reader = await account("thread_reader", { profile: false });
  const spammer = await account("thread_spammer");
  const external = await account("thread_external");

  const form = (cookie: string, path: string, fields: Record<string, string>) =>
    fetch(base + path, {
      method: "POST",
      redirect: "manual",
      headers: { cookie, accept: "text/html", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields),
    });
  const json = (cookie: string, path: string, method = "GET", body?: unknown) =>
    fetch(base + path, {
      method,
      redirect: "manual",
      headers: {
        cookie,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  async function page<T>(path: string, cookie: string) {
    const res = await fetch(base + path, { headers: { cookie, accept: "text/html" } });
    const html = await res.text();
    const payload = html.match(/<script id="page-data" type="application\/json">(.*?)<\/script>/s)?.[1];
    assert.ok(payload, path);
    return { res, html, data: JSON.parse(payload) as T };
  }
  async function post(cookie: string, fields: Record<string, string>) {
    const res = await form(cookie, "/threads", fields);
    assert.equal(res.status, 303, await res.clone().text());
    const id = Number(res.headers.get("location")!.split("/").pop());
    assert.ok(id > 0);
    return id;
  }

  try {
    await t.test("logged-out visitors get a sign-in prompt and no threads", async () => {
      await post(author.cookie, { category: "study", title: "Secret campus plans", body: "Members only" });
      const { res, html, data } = await page<{ threads: ThreadListData }>("/threads", "");
      assert.equal(res.status, 200);
      assert.equal(data.threads.signedIn, false);
      assert.deepEqual(data.threads.threads, []);
      assert.doesNotMatch(html, /Secret campus plans/);
      assert.match(html, /Log in to read and post threads/);
      assert.equal((await json("", "/threads")).status, 401);
      const detail = await fetch(`${base}/threads/1`, { redirect: "manual" });
      assert.equal(detail.status, 302);
    });

    await t.test("posting a thread shows it first in the list and in its category", async () => {
      const id = await post(author.cookie, {
        category: "gaming",
        title: "  Looking for a Diamond+ duo  ",
        body: "Chill comms, no tilt.\r\nDrop your rank below.",
      });
      const { data } = await page<{ threads: ThreadListData }>("/threads", replier.cookie);
      const first = data.threads.threads[0];
      assert.equal(first.id, id);
      assert.equal(first.title, "Looking for a Diamond+ duo");
      assert.equal(first.body, "Chill comms, no tilt.\nDrop your rank below.");
      assert.equal(first.category, "gaming");
      assert.equal(first.author.username, author.user.username);
      assert.equal(first.author.href, `/users/${author.user.username}`);
      assert.equal(first.mine, false);
      assert.equal(first.createdLabel, "just now");
      assert.equal(data.threads.counts.all, 2);
      assert.equal(data.threads.counts.gaming, 1);

      const study = await page<{ threads: ThreadListData }>("/threads?category=study", replier.cookie);
      assert.ok(study.data.threads.threads.every((thread) => thread.category === "study"));
      assert.ok(!study.data.threads.threads.some((thread) => thread.id === id));
    });

    await t.test("invalid threads are rejected and the form keeps what was typed", async () => {
      const res = await form(author.cookie, "/threads", { category: "memes", title: "", body: "Kept text" });
      assert.equal(res.status, 400);
      const html = await res.text();
      assert.match(html, /Choose a category/);
      assert.match(html, /Give your thread a title/);
      assert.match(html, /Kept text/);
      const tooLong = await json(author.cookie, "/threads", "POST", {
        category: "study",
        title: "x".repeat(101),
        body: "y".repeat(5001),
      });
      assert.equal(tooLong.status, 400);
      const { errors } = await tooLong.json();
      assert.ok(errors.title && errors.body);
    });

    await t.test("students without a profile can read but not post", async () => {
      const { html, data } = await page<{ threads: ThreadListData }>("/threads", reader.cookie);
      assert.equal(data.threads.hasProfile, false);
      assert.ok(data.threads.threads.length > 0);
      assert.match(html, /Create your profile/);
      assert.doesNotMatch(html, /action="\/threads\/\d+\/like"/);
      const res = await form(reader.cookie, "/threads", { category: "study", title: "Hi", body: "There" });
      assert.equal(res.status, 409);
    });

    await t.test("replies appear in order; the thread author and reply author can remove them", async () => {
      const id = await post(author.cookie, { category: "friends", title: "Board games Friday?", body: "Who's in?" });
      const first = await form(replier.cookie, `/threads/${id}/replies`, { body: "I'm in!" });
      assert.equal(first.status, 303);
      assert.match(first.headers.get("location")!, new RegExp(`^/threads/${id}#reply-\\d+$`));
      await form(hidden.cookie, `/threads/${id}/replies`, { body: "Me too" });
      await form(external.cookie, `/threads/${id}/replies`, { body: "Same" });

      const empty = await form(replier.cookie, `/threads/${id}/replies`, { body: "   " });
      assert.equal(empty.status, 400);
      assert.match(await empty.text(), /Write a reply first/);
      assert.equal((await form(replier.cookie, "/threads/999999/replies", { body: "Hello?" })).status, 404);

      const { data } = await page<{ thread: ThreadDetailData }>(`/threads/${id}`, replier.cookie);
      assert.equal(data.thread.thread.replyCount, 3);
      assert.deepEqual(data.thread.replies.map((r) => r.body), ["I'm in!", "Me too", "Same"]);
      assert.deepEqual(data.thread.replies.map((r) => r.canDelete), [true, false, false]);

      // A private profile still shows its username on posts, but no link or photo.
      const privateReply = data.thread.replies[1];
      assert.equal(privateReply.author.username, hidden.user.username);
      assert.equal(privateReply.author.href, null);
      assert.equal(privateReply.author.photo, null);
      const campusReply = data.thread.replies[0];
      assert.equal(campusReply.author.photo, `/users/${replier.user.username}/photo`);
      // Photos linked from other sites are never shown, so reading threads can't contact them.
      assert.equal(data.thread.replies[2].author.photo, null);
      assert.equal(data.thread.replies[2].author.href, `/users/${external.user.username}`);

      const [mine, theirs, third] = data.thread.replies;
      assert.equal((await form(author.cookie, `/threads/${id}/replies/${third.id}/delete`, {})).status, 303);
      assert.equal(
        (await form(replier.cookie, `/threads/${id}/replies/${theirs.id}/delete`, {})).status,
        404,
      );
      assert.equal((await form(author.cookie, `/threads/${id}/replies/${theirs.id}/delete`, {})).status, 303);
      const removed = await form(replier.cookie, `/threads/${id}/replies/${mine.id}/delete`, {});
      assert.equal(removed.status, 303);
      assert.equal(removed.headers.get("location"), `/threads/${id}?reply_deleted=1`);
      const after = await page<{ thread: ThreadDetailData }>(`/threads/${id}`, author.cookie);
      assert.equal(after.data.thread.replies.length, 0);
    });

    await t.test("likes count once per student and can be undone", async () => {
      const id = await post(author.cookie, { category: "general", title: "Best coffee on campus?", body: "Go." });
      for (let i = 0; i < 2; i++) {
        const res = await form(replier.cookie, `/threads/${id}/like`, { returnTo: `/threads#thread-${id}` });
        assert.equal(res.status, 303);
        assert.equal(res.headers.get("location"), `/threads#thread-${id}`);
      }
      await form(author.cookie, `/threads/${id}/like`, {});
      let { data } = await page<{ thread: ThreadDetailData }>(`/threads/${id}`, replier.cookie);
      assert.equal(data.thread.thread.likeCount, 2);
      assert.equal(data.thread.thread.likedByMe, true);

      const offsite = await form(replier.cookie, `/threads/${id}/unlike`, { returnTo: "//evil.example/threads" });
      assert.equal(offsite.headers.get("location"), `/threads/${id}`);
      ({ data } = await page<{ thread: ThreadDetailData }>(`/threads/${id}`, replier.cookie));
      assert.equal(data.thread.thread.likeCount, 1);
      assert.equal(data.thread.thread.likedByMe, false);

      const api = await json(replier.cookie, `/threads/${id}/like`, "POST");
      assert.deepEqual(await api.json(), { liked: true, like_count: 2 });
      assert.equal((await form(replier.cookie, "/threads/999999/like", {})).status, 404);
    });

    await t.test("only the author can edit, and edits are marked", async () => {
      const id = await post(author.cookie, { category: "study", title: "Original", body: "First draft" });
      assert.equal((await fetch(`${base}/threads/${id}/edit`, { headers: { cookie: replier.cookie } })).status, 404);
      assert.equal(
        (await form(replier.cookie, `/threads/${id}/edit`, { category: "study", title: "Hijacked", body: "x" })).status,
        404,
      );
      const editPage = await fetch(`${base}/threads/${id}/edit`, { headers: { cookie: author.cookie } });
      assert.equal(editPage.status, 200);
      assert.match(await editPage.text(), /First draft/);

      await db
        .updateTable("threads")
        .set({ created_at: new Date(Date.now() - 3 * 60 * 60_000) })
        .where("id", "=", id)
        .execute();
      const res = await form(author.cookie, `/threads/${id}/edit`, {
        category: "gaming",
        title: "Updated",
        body: "Second draft",
      });
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), `/threads/${id}?edited=1`);
      const { html, data } = await page<{ thread: ThreadDetailData; notice?: string }>(
        `/threads/${id}?edited=1`,
        author.cookie,
      );
      assert.equal(data.notice, "Saved your changes.");
      assert.equal(data.thread.thread.title, "Updated");
      assert.equal(data.thread.thread.category, "gaming");
      assert.equal(data.thread.thread.edited, true);
      assert.equal(data.thread.thread.mine, true);
      assert.equal(data.thread.thread.createdLabel, "3h ago");
      assert.match(html, /· edited/);
    });

    await t.test("only the author can delete a thread, and its replies go with it", async () => {
      const id = await post(author.cookie, { category: "study", title: "Delete me", body: "Soon gone" });
      await form(replier.cookie, `/threads/${id}/replies`, { body: "Reply" });
      assert.equal((await form(replier.cookie, `/threads/${id}/delete`, {})).status, 404);
      const res = await form(author.cookie, `/threads/${id}/delete`, {});
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), "/threads?deleted=1");
      assert.equal((await fetch(`${base}/threads/${id}`, { headers: { cookie: author.cookie } })).status, 404);
      const orphans = await db.selectFrom("threads_reply").select("id").where("thread_id", "=", id).execute();
      assert.equal(orphans.length, 0);
    });

    await t.test("posts are shown as text, never as HTML", async () => {
      const id = await post(author.cookie, {
        category: "general",
        title: "<img src=x onerror=alert(1)>",
        body: "</script><script>alert('x')</script>",
      });
      const res = await fetch(`${base}/threads/${id}`, { headers: { cookie: replier.cookie } });
      const html = await res.text();
      assert.doesNotMatch(html, /<img src=x/);
      assert.doesNotMatch(html, /<script>alert/);
      assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    });

    await t.test("long threads are previewed in the list and pages work", async () => {
      const long = await post(author.cookie, { category: "friends", title: "Long one", body: "word ".repeat(200) });
      const { data } = await page<{ threads: ThreadListData }>("/threads?category=friends", replier.cookie);
      const preview = data.threads.threads.find((thread) => thread.id === long)!;
      assert.equal(preview.truncated, true);
      assert.ok(preview.body.length <= 281);

      await db
        .insertInto("threads")
        .values(
          Array.from({ length: 21 }, (_, i) => ({
            profile_id: author.profile!.id,
            category: "general",
            title: `Filler ${i}`,
            body: "Filler",
          })),
        )
        .execute();
      const first = await page<{ threads: ThreadListData }>("/threads?category=general", replier.cookie);
      assert.equal(first.data.threads.threads.length, 20);
      assert.equal(first.data.threads.hasMore, true);
      const second = await page<{ threads: ThreadListData }>("/threads?category=general&page=2", replier.cookie);
      assert.ok(second.data.threads.threads.length >= 2);
      assert.equal(second.data.threads.page, 2);
    });

    await t.test("unknown thread addresses are 404s", async () => {
      for (const path of ["/threads/abc", "/threads/0", "/threads/99999999999", "/threads/999999"]) {
        const res = await fetch(base + path, { headers: { cookie: replier.cookie } });
        assert.equal(res.status, 404, path);
      }
    });

    await t.test("a student can only start so many threads an hour", async () => {
      for (let i = 0; i < 10; i++)
        await post(spammer.cookie, { category: "general", title: `Post ${i}`, body: "Hi" });
      const res = await form(spammer.cookie, "/threads", { category: "general", title: "One more", body: "Hi" });
      assert.equal(res.status, 429);
      assert.ok(Number(res.headers.get("retry-after")) > 0);
      // Other students are unaffected.
      await post(author.cookie, { category: "general", title: "Still fine", body: "Hi" });
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    const rollback = await migrator.migrateTo(NO_MIGRATIONS);
    await db.destroy();
    if (rollback.error) throw rollback.error;
  }
});

test("timeAgo labels", () => {
  const now = new Date("2026-12-03T20:00:00Z");
  assert.equal(timeAgo(new Date("2026-12-03T19:59:30Z"), now), "just now");
  assert.equal(timeAgo(new Date("2026-12-03T19:15:00Z"), now), "45m ago");
  assert.equal(timeAgo(new Date("2026-12-03T15:00:00Z"), now), "5h ago");
  assert.equal(timeAgo(new Date("2026-12-01T20:00:00Z"), now), "2d ago");
  assert.equal(timeAgo(new Date("2026-11-01T20:00:00Z"), now), "Nov 1");
  assert.equal(timeAgo(new Date("2025-11-01T20:00:00Z"), now), "Nov 1, 2025");
});
