import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { createSession, SESSION_COOKIE } from "../src/features/auth/sessions.js";
import { PHOTO_URL } from "../src/features/profile/photo.js";
import type { ConversationData, DirectMessage, MessagesInboxData } from "../src/features/messages/messages.js";
import { createTestDatabase } from "./helpers/db.js";

// Who may message whom: sign-in, profiles, friendship, pausing, privacy,
// strangers to a conversation, and deleting accounts.
test("direct message access", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  async function account(
    username: string,
    options: {
      profile?: boolean;
      visibility?: "campus" | "friends" | "private";
      picture?: string | null;
      paused?: boolean;
    } = {},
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
              paused: options.paused ?? false,
              // Uploaded photo; the image itself isn't needed for these tests.
              profile_picture: options.picture === undefined ? PHOTO_URL : options.picture,
            })
            .returningAll()
            .executeTakeFirstOrThrow();
    return { user, profile, cookie: `${SESSION_COOKIE}=${token}` };
  }
  type Account = Awaited<ReturnType<typeof account>>;

  async function befriend(one: Account, two: Account) {
    const a = Math.min(one.profile!.id, two.profile!.id);
    const b = Math.max(one.profile!.id, two.profile!.id);
    await db.insertInto("friends").values({ profile_a_id: a, profile_b_id: b }).execute();
  }
  async function unfriend(one: Account, two: Account) {
    const a = Math.min(one.profile!.id, two.profile!.id);
    const b = Math.max(one.profile!.id, two.profile!.id);
    await db.deleteFrom("friends").where("profile_a_id", "=", a).where("profile_b_id", "=", b).execute();
  }

  const me = await account("dm_me");
  const pal = await account("dm_pal");
  const third = await account("dm_third");
  const stranger = await account("dm_stranger");
  const noProfile = await account("dm_noprof", { profile: false });
  const hidden = await account("dm_hidden", { visibility: "private" });
  const circle = await account("dm_circle", { visibility: "friends" });
  const aloof = await account("dm_aloof", { visibility: "friends" });
  const external = await account("dm_external", { picture: "https://example.test/photo.png" });
  const plain = await account("dm_plain", { picture: null });
  const pauser = await account("dm_pauser");
  const napper = await account("dm_napper", { paused: true });
  const ex = await account("dm_ex");
  const leaver = await account("dm_leaver");
  const quitter = await account("dm_quitter");
  const lapsed = await account("dm_lapsed");

  for (const friend of [pal, third, hidden, circle, external, plain, pauser, napper, ex, leaver, quitter, lapsed])
    await befriend(me, friend);
  await befriend(third, pal);
  await befriend(quitter, pal);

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
  const html = (cookie: string, path: string) =>
    fetch(base + path, { redirect: "manual", headers: { cookie, accept: "text/html" } });
  async function page<T>(path: string, cookie: string) {
    const res = await fetch(base + path, { headers: { cookie, accept: "text/html" } });
    const text = await res.text();
    const payload = text.match(/<script id="page-data" type="application\/json">(.*?)<\/script>/s)?.[1];
    assert.ok(payload, path);
    return { res, html: text, data: JSON.parse(payload) as T };
  }
  async function send(from: Account, to: string, body: string) {
    const res = await json(from.cookie, `/messages/${to}`, "POST", { body });
    assert.equal(res.status, 201, await res.clone().text());
    return (await res.json()) as DirectMessage;
  }
  async function conversation(viewer: Account, username: string) {
    const res = await json(viewer.cookie, `/messages/${username}`);
    assert.equal(res.status, 200, await res.clone().text());
    return (await res.json()) as ConversationData;
  }
  async function inbox(viewer: Account) {
    const res = await json(viewer.cookie, "/messages");
    assert.equal(res.status, 200, await res.clone().text());
    return (await res.json()) as MessagesInboxData;
  }
  async function expectError(res: Response, status: number, message: string) {
    const text = await res.text();
    assert.equal(res.status, status, text);
    assert.equal(JSON.parse(text).error, message);
  }
  function assertPrivate(res: Response) {
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.match(res.headers.get("vary") ?? "", /Accept/i);
  }
  const messageCount = async () =>
    Number((await db.selectFrom("messages").select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n);
  const conversationBetween = (one: Account, two: Account) =>
    db
      .selectFrom("conversations")
      .selectAll()
      .where("profile_a_id", "=", Math.min(one.profile!.id, two.profile!.id))
      .where("profile_b_id", "=", Math.max(one.profile!.id, two.profile!.id))
      .executeTakeFirst();

  try {
    await t.test("logged-out visitors are sent to log in or get 401", async () => {
      for (const path of ["/messages", "/messages/dm_pal", "/messages/dm_pal?before=5"]) {
        const res = await html("", path);
        assert.equal(res.status, 302, path);
        assert.equal(res.headers.get("location"), `/login?next=${encodeURIComponent(path)}`);
        assertPrivate(res);
        const api = await json("", path);
        assert.equal(api.status, 401, path);
        assertPrivate(api);
      }
      assert.equal((await form("", "/messages/dm_pal", { body: "Hi" })).status, 401);
      assert.equal((await json("", "/messages/dm_pal", "POST", { body: "Hi" })).status, 401);
      assert.equal((await form("", "/messages/dm_pal/messages/1/delete", {})).status, 401);
      assert.equal((await json("", "/messages/dm_pal/messages/1", "DELETE")).status, 401);
      // A stale session cookie is the same as none.
      assert.equal((await json(`${SESSION_COOKIE}=not-a-session`, "/messages")).status, 401);
      assert.equal(await messageCount(), 0);
    });

    await t.test("students without a profile see an empty inbox and can't open or send", async () => {
      const data = await inbox(noProfile);
      assert.deepEqual(data, { hasProfile: false, conversations: [], friends: [], matches: [], totalUnread: 0 });
      const rendered = await page<{ messages: MessagesInboxData }>("/messages", noProfile.cookie);
      assert.equal(rendered.res.status, 200);
      assert.equal(rendered.data.messages.hasProfile, false);

      const message = "Create your profile before sending messages.";
      await expectError(await json(noProfile.cookie, "/messages/dm_pal"), 409, message);
      await expectError(await json(noProfile.cookie, "/messages/dm_pal", "POST", { body: "Hi" }), 409, message);
      await expectError(await json(noProfile.cookie, "/messages/dm_pal/messages/1", "DELETE"), 409, message);
      const opened = await html(noProfile.cookie, "/messages/dm_pal");
      assert.equal(opened.status, 409);
      assertPrivate(opened);
      assert.match(await opened.text(), /Create your profile before sending messages/);
      const posted = await form(noProfile.cookie, "/messages/dm_pal", { body: "Hi" });
      assert.equal(posted.status, 409);
      assert.equal((await form(noProfile.cookie, "/messages/dm_pal/messages/1/delete", {})).status, 409);
      assert.equal(await messageCount(), 0);
    });

    await t.test("unknown students and students without a profile are 404s", async () => {
      for (const username of ["dm_nobody", "dm_noprof", "%20"]) {
        await expectError(await json(me.cookie, `/messages/${username}`), 404, "Student not found");
        const opened = await html(me.cookie, `/messages/${username}`);
        assert.equal(opened.status, 404, username);
        assertPrivate(opened);
        assert.equal((await json(me.cookie, `/messages/${username}`, "POST", { body: "Hi" })).status, 404, username);
        assert.equal((await form(me.cookie, `/messages/${username}`, { body: "Hi" })).status, 404, username);
      }
      assert.equal(await messageCount(), 0);
    });

    await t.test("students can't message themselves", async () => {
      for (const username of ["dm_me", "DM_Me"]) {
        const opened = await html(me.cookie, `/messages/${username}`);
        assert.equal(opened.status, 303, username);
        assert.equal(opened.headers.get("location"), "/messages");
        await expectError(await json(me.cookie, `/messages/${username}`), 400, "You can't message yourself.");
        const posted = await json(me.cookie, `/messages/${username}`, "POST", { body: "Note to self" });
        assert.ok(posted.status >= 400 && posted.status < 500, String(posted.status));
        const formPost = await form(me.cookie, `/messages/${username}`, { body: "Note to self" });
        assert.ok(formPost.status >= 400 && formPost.status < 500, String(formPost.status));
      }
      assert.equal(await messageCount(), 0);
      assert.equal((await db.selectFrom("conversations").selectAll().execute()).length, 0);
    });

    await t.test("non-friends can see who they'd message but can't send", async () => {
      const data = await conversation(me, "dm_stranger");
      assert.equal(data.with.username, "dm_stranger");
      assert.equal(data.conversationId, null);
      assert.deepEqual(data.messages, []);
      assert.equal(data.canSend, false);
      assert.equal(data.cannotSendReason, "You can only message friends and dating matches.");

      await expectError(
        await json(me.cookie, "/messages/dm_stranger", "POST", { body: "Hey" }),
        403,
        "You can only message friends and dating matches.",
      );
      const formPost = await form(me.cookie, "/messages/dm_stranger", { body: "Hey" });
      assert.equal(formPost.status, 403);
      assert.match(await formPost.text(), /You can only message friends and dating matches/);
      // The other direction too.
      await expectError(
        await json(stranger.cookie, "/messages/dm_me", "POST", { body: "Hey" }),
        403,
        "You can only message friends and dating matches.",
      );
      assert.equal(await conversationBetween(me, stranger), undefined);
      assert.equal(await messageCount(), 0);

      const rendered = await page<{ conversation: ConversationData }>("/messages/dm_stranger", me.cookie);
      assert.equal(rendered.res.status, 200);
      assert.equal(rendered.data.conversation.canSend, false);
      assert.match(rendered.html, /You can only message friends and dating matches/);

      // Strangers aren't offered as people to start a conversation with.
      const own = await inbox(me);
      assert.ok(!own.friends.some((person) => person.username === "dm_stranger"));
      assert.ok(!(await inbox(stranger)).friends.some((person) => person.username === "dm_me"));
    });

    await t.test("private and paused profiles are 404s to strangers, like /users", async () => {
      // dm_third isn't friends with dm_hidden (private) or dm_napper (paused).
      for (const username of ["dm_hidden", "dm_napper"]) {
        await expectError(await json(third.cookie, `/messages/${username}`), 404, "Student not found");
        assert.equal((await html(third.cookie, `/messages/${username}`)).status, 404, username);
        await expectError(
          await json(third.cookie, `/messages/${username}`, "POST", { body: "Hi" }),
          404,
          "Student not found",
        );
        assert.equal((await form(third.cookie, `/messages/${username}`, { body: "Hi" })).status, 404, username);
        assert.equal((await json(third.cookie, `/users/${username}`)).status, 404, username);
      }
      // Friends still reach them.
      assert.equal((await conversation(me, "dm_hidden")).with.username, "dm_hidden");
      assert.equal(await messageCount(), 0);
    });

    await t.test("only friends learn that a student paused their profile", async () => {
      // An old conversation stays readable after unfriending, then they pause.
      await send(me, "dm_lapsed", "See you around");
      await unfriend(me, lapsed);
      await db.updateTable("profiles").set({ paused: true }).where("id", "=", lapsed.profile!.id).execute();

      const data = await conversation(me, "dm_lapsed");
      assert.deepEqual(data.messages.map((message) => message.body), ["See you around"]);
      assert.equal(data.canSend, false);
      assert.equal(data.cannotSendReason, "You can only message friends and dating matches.");
      await expectError(
        await json(me.cookie, "/messages/dm_lapsed", "POST", { body: "Hello?" }),
        403,
        "You can only message friends and dating matches.",
      );
      assert.equal((await form(me.cookie, "/messages/dm_lapsed", { body: "Hello?" })).status, 403);
      const summary = (await inbox(me)).conversations.find((row) => row.with.username === "dm_lapsed");
      assert.equal(summary?.canSend, false);
    });

    await t.test("friends can message each other both ways", async () => {
      const first = await send(me, "dm_pal", "Hi pal");
      assert.equal(first.fromMe, true);
      const formPost = await form(pal.cookie, "/messages/dm_me", { body: "Hi back" });
      assert.equal(formPost.status, 303);
      assert.match(formPost.headers.get("location") ?? "", /^\/messages\/dm_me#message-\d+$/);
      const data = await conversation(me, "dm_pal");
      assert.equal(data.canSend, true);
      assert.equal(data.cannotSendReason, null);
      assert.deepEqual(data.messages.map((message) => [message.body, message.fromMe]), [
        ["Hi pal", true],
        ["Hi back", false],
      ]);
    });

    await t.test("unfriending keeps the history readable but stops sending", async () => {
      const mine = await send(me, "dm_ex", "Before");
      await send(ex, "dm_me", "Also before");
      await send(me, "dm_ex", "Still before");
      await unfriend(me, ex);

      for (const [viewer, other] of [[me, "dm_ex"], [ex, "dm_me"]] as const) {
        const data = await conversation(viewer, other);
        assert.ok(data.conversationId);
        assert.deepEqual(data.messages.map((message) => message.body), ["Before", "Also before", "Still before"]);
        assert.equal(data.canSend, false);
        assert.equal(data.cannotSendReason, "You can only message friends and dating matches.");
        await expectError(
          await json(viewer.cookie, `/messages/${other}`, "POST", { body: "After" }),
          403,
          "You can only message friends and dating matches.",
        );
        assert.equal((await form(viewer.cookie, `/messages/${other}`, { body: "After" })).status, 403);
      }
      const rendered = await page<{ conversation: ConversationData }>("/messages/dm_ex", me.cookie);
      assert.match(rendered.html, /Also before/);
      assert.match(rendered.html, /You can only message friends and dating matches/);

      const summary = (await inbox(me)).conversations.find((row) => row.with.username === "dm_ex");
      assert.ok(summary);
      assert.equal(summary.canSend, false);
      assert.equal(summary.lastMessage?.body, "Still before");
      assert.ok((await inbox(ex)).conversations.some((row) => row.with.username === "dm_me"));

      // Your own messages are still yours to delete.
      const deleted = await json(me.cookie, `/messages/dm_ex/messages/${mine.id}`, "DELETE");
      assert.equal(deleted.status, 200);
      assert.deepEqual(await deleted.json(), { message: "Message deleted" });
      assert.deepEqual((await conversation(ex, "dm_me")).messages.map((message) => message.body), [
        "Also before",
        "Still before",
      ]);
    });

    await t.test("a paused friend's history stays readable, but nobody can message them", async () => {
      assert.ok((await inbox(me)).friends.some((person) => person.username === "dm_pauser"));
      await send(me, "dm_pauser", "Are you there?");
      await send(pauser, "dm_me", "Taking a break soon");
      await db.updateTable("profiles").set({ paused: true }).where("id", "=", pauser.profile!.id).execute();

      const data = await conversation(me, "dm_pauser");
      assert.equal(data.with.username, "dm_pauser");
      // Paused profiles can't be opened, like everywhere else.
      assert.equal(data.with.profileHref, null);
      assert.equal(data.with.photo, null);
      assert.deepEqual(data.messages.map((message) => message.body), ["Are you there?", "Taking a break soon"]);
      assert.equal(data.canSend, false);
      assert.equal(data.cannotSendReason, "This student has paused their profile.");
      await expectError(
        await json(me.cookie, "/messages/dm_pauser", "POST", { body: "Hello?" }),
        409,
        "This student has paused their profile.",
      );
      const formPost = await form(me.cookie, "/messages/dm_pauser", { body: "Hello?" });
      assert.equal(formPost.status, 409);
      assert.match(await formPost.text(), /This student has paused their profile/);

      const summary = (await inbox(me)).conversations.find((row) => row.with.username === "dm_pauser");
      assert.ok(summary);
      assert.equal(summary.canSend, false);
      assert.equal(summary.with.photo, null);
      assert.equal(summary.with.profileHref, null);

      // Paused friends without a conversation aren't offered either.
      assert.ok(!(await inbox(me)).friends.some((person) => person.username === "dm_napper"));
      await expectError(
        await json(me.cookie, "/messages/dm_napper", "POST", { body: "Hi" }),
        409,
        "This student has paused their profile.",
      );
      assert.equal(await conversationBetween(me, napper), undefined);
    });

    await t.test("a paused student can read but must resume to send", async () => {
      const data = await conversation(pauser, "dm_me");
      assert.deepEqual(data.messages.map((message) => message.body), ["Are you there?", "Taking a break soon"]);
      assert.equal(data.with.username, "dm_me");
      assert.equal(data.canSend, false);
      assert.equal(data.cannotSendReason, "Resume your profile to send messages.");
      await expectError(
        await json(pauser.cookie, "/messages/dm_me", "POST", { body: "Back" }),
        409,
        "Resume your profile to send messages.",
      );
      assert.equal((await form(pauser.cookie, "/messages/dm_me", { body: "Back" })).status, 409);
      // Their own pause comes first, even for students they aren't friends with.
      assert.equal((await conversation(pauser, "dm_stranger")).cannotSendReason, "Resume your profile to send messages.");
      await expectError(
        await json(pauser.cookie, "/messages/dm_stranger", "POST", { body: "Hi" }),
        409,
        "Resume your profile to send messages.",
      );
      assert.equal(await napperSends(), 409);
      const own = await inbox(pauser);
      assert.equal(own.hasProfile, true);
      assert.equal(own.conversations.find((row) => row.with.username === "dm_me")?.canSend, false);

      // Resuming lets them send again.
      await db.updateTable("profiles").set({ paused: false }).where("id", "=", pauser.profile!.id).execute();
      await send(pauser, "dm_me", "Back now");
      assert.equal((await conversation(me, "dm_pauser")).canSend, true);
    });
    async function napperSends() {
      const res = await json(napper.cookie, "/messages/dm_me", "POST", { body: "Hi" });
      assert.equal((await res.json()).error, "Resume your profile to send messages.");
      return res.status;
    }

    await t.test("photos and profile links follow the other student's privacy settings", async () => {
      const cases: [string, string | null, string | null][] = [
        // username, profileHref, photo
        ["dm_pal", "/users/dm_pal", "/users/dm_pal/photo"],
        ["dm_hidden", null, null],
        ["dm_circle", "/users/dm_circle", "/users/dm_circle/photo"],
        // Friends-only profiles open (as a limited page) for non-friends too, like thread authors.
        ["dm_aloof", "/users/dm_aloof", "/users/dm_aloof/photo"],
        // External image URLs are never shown, and no photo means none.
        ["dm_external", "/users/dm_external", null],
        ["dm_plain", "/users/dm_plain", null],
      ];
      for (const [username, profileHref, photo] of cases) {
        const data = await conversation(me, username);
        assert.equal(data.with.username, username);
        assert.equal(data.with.profileHref, profileHref, username);
        assert.equal(data.with.photo, photo, username);
      }

      // The inbox's friend list follows the same rules.
      const friends = new Map((await inbox(me)).friends.map((person) => [person.username, person]));
      for (const [username, profileHref, photo] of cases) {
        if (username === "dm_pal" || username === "dm_aloof") continue;
        const person = friends.get(username);
        assert.ok(person, username);
        assert.equal(person.profileHref, profileHref, username);
        assert.equal(person.photo, photo, username);
      }

      // So does a conversation summary, and the private student's page links nowhere.
      await send(me, "dm_hidden", "Hi hidden");
      await send(hidden, "dm_me", "Hi from hiding");
      const summary = (await inbox(me)).conversations.find((row) => row.with.username === "dm_hidden");
      assert.ok(summary);
      assert.equal(summary.with.profileHref, null);
      assert.equal(summary.with.photo, null);
      const rendered = await page<{ conversation: ConversationData }>("/messages/dm_hidden", me.cookie);
      assert.match(rendered.html, /dm_hidden/);
      assert.doesNotMatch(rendered.html, /\/users\/dm_hidden/);
      const inboxPage = await page<{ messages: MessagesInboxData }>("/messages", me.cookie);
      assert.doesNotMatch(inboxPage.html, /\/users\/dm_hidden/);

      // The private student still sees the viewer's campus profile.
      const reverse = await conversation(hidden, "dm_me");
      assert.equal(reverse.with.profileHref, "/users/dm_me");
      assert.equal(reverse.with.photo, "/users/dm_me/photo");
    });

    await t.test("a third student can never read or delete someone else's conversation", async () => {
      const mine = await send(me, "dm_pal", "Secret plans for Friday");
      const theirs = await send(pal, "dm_me", "Secret reply");
      const before = await conversationBetween(me, pal);
      assert.ok(before);

      // Opening either participant shows only third's own (empty) conversation with them.
      for (const path of ["/messages/dm_pal", "/messages/dm_me", `/messages/dm_pal?before=${theirs.id + 1}`, "/messages/dm_me?before=2147483647"]) {
        const res = await json(third.cookie, path);
        assert.equal(res.status, 200, path);
        const data = (await res.json()) as ConversationData;
        assert.equal(data.conversationId, null, path);
        assert.deepEqual(data.messages, [], path);
        const rendered = await page<{ conversation: ConversationData }>(path, third.cookie);
        assert.doesNotMatch(rendered.html, /Secret/, path);
      }
      const thirdInbox = await inbox(third);
      assert.deepEqual(thirdInbox.conversations, []);
      assert.equal(thirdInbox.totalUnread, 0);
      assert.doesNotMatch((await page<{ messages: MessagesInboxData }>("/messages", third.cookie)).html, /Secret/);

      // No URL lets the third student delete either message.
      for (const id of [mine.id, theirs.id]) {
        for (const username of ["dm_pal", "dm_me", "dm_third", "dm_stranger", "dm_nobody"]) {
          await expectError(
            await json(third.cookie, `/messages/${username}/messages/${id}`, "DELETE"),
            404,
            "Message not found",
          );
          await expectError(
            await json(third.cookie, `/messages/${username}/messages/${id}/delete`, "POST"),
            404,
            "Message not found",
          );
          const res = await form(third.cookie, `/messages/${username}/messages/${id}/delete`, {});
          assert.equal(res.status, 404, `${username} ${id}`);
          assertPrivate(res);
        }
      }
      // Even sending to both of them doesn't open their conversation.
      await send(third, "dm_pal", "Hi pal, it's third");
      assert.ok(!(await conversation(third, "dm_pal")).messages.some((message) => message.body.startsWith("Secret")));
      await expectError(await json(third.cookie, `/messages/dm_pal/messages/${mine.id}`, "DELETE"), 404, "Message not found");

      // Participants can't delete each other's messages, or their own through another conversation.
      await expectError(await json(pal.cookie, `/messages/dm_me/messages/${mine.id}`, "DELETE"), 404, "Message not found");
      assert.equal((await form(pal.cookie, `/messages/dm_me/messages/${mine.id}/delete`, {})).status, 404);
      await expectError(await json(me.cookie, `/messages/dm_third/messages/${mine.id}`, "DELETE"), 404, "Message not found");
      await expectError(await json(me.cookie, `/messages/dm_stranger/messages/${mine.id}`, "DELETE"), 404, "Message not found");
      await expectError(await json(me.cookie, `/messages/dm_pal/messages/${theirs.id}`, "DELETE"), 404, "Message not found");

      // Bad message ids are missing pages.
      for (const id of ["abc", "0", "-1", "1.5", "99999999999", "2147483648", "999999"]) {
        assert.equal((await json(me.cookie, `/messages/dm_pal/messages/${id}`, "DELETE")).status, 404, id);
        assert.equal((await form(me.cookie, `/messages/dm_pal/messages/${id}/delete`, {})).status, 404, id);
      }

      // Nothing was removed, and the third student's visits didn't mark anything read.
      const left = await db
        .selectFrom("messages")
        .select("id")
        .where("id", "in", [mine.id, theirs.id])
        .execute();
      assert.equal(left.length, 2);
      const after = await conversationBetween(me, pal);
      assert.equal(after?.profile_a_last_read, before.profile_a_last_read);
      assert.equal(after?.profile_b_last_read, before.profile_b_last_read);
      const meData = await conversation(me, "dm_pal");
      assert.ok(meData.messages.some((message) => message.id === mine.id));
      assert.ok(meData.messages.some((message) => message.id === theirs.id));

      // The owner, through the right conversation, can delete it.
      const deleted = await form(me.cookie, `/messages/dm_pal/messages/${mine.id}/delete`, {});
      assert.equal(deleted.status, 303);
      assert.equal(deleted.headers.get("location"), "/messages/dm_pal?deleted=1");
      const notice = await page<{ conversation: ConversationData }>("/messages/dm_pal?deleted=1", me.cookie);
      assert.match(notice.html, /Message deleted\./);
      assert.ok(!notice.data.conversation.messages.some((message) => message.id === mine.id));
      // And only once.
      assert.equal((await form(me.cookie, `/messages/dm_pal/messages/${mine.id}/delete`, {})).status, 404);
    });

    await t.test("deleting a profile or an account removes its conversations and messages", async () => {
      await send(me, "dm_leaver", "Bye?");
      await send(leaver, "dm_me", "Bye!");
      await send(me, "dm_quitter", "Leaving?");
      await send(quitter, "dm_me", "Yes");
      await send(quitter, "dm_pal", "Bye pal");
      const leaverConversation = await conversationBetween(me, leaver);
      const quitterConversation = await conversationBetween(me, quitter);
      assert.ok(leaverConversation && quitterConversation);

      const removed = await form(leaver.cookie, "/profile/delete", { confirm: "dm_leaver" });
      assert.equal(removed.status, 303, await removed.clone().text());
      await db.deleteFrom("users").where("id", "=", quitter.user.id).execute();

      for (const [account, row] of [[leaver, leaverConversation], [quitter, quitterConversation]] as const) {
        const profileId = account.profile!.id;
        assert.equal(
          (await db
            .selectFrom("conversations")
            .select("id")
            .where((eb) => eb.or([eb("profile_a_id", "=", profileId), eb("profile_b_id", "=", profileId)]))
            .execute()).length,
          0,
        );
        assert.equal((await db.selectFrom("messages").select("id").where("sender_id", "=", profileId).execute()).length, 0);
        // The other side's messages in that conversation go too.
        assert.equal((await db.selectFrom("messages").select("id").where("conversation_id", "=", row.id).execute()).length, 0);
      }

      const own = await inbox(me);
      assert.ok(!own.conversations.some((row) => ["dm_leaver", "dm_quitter"].includes(row.with.username)));
      assert.ok(!own.friends.some((person) => ["dm_leaver", "dm_quitter"].includes(person.username)));
      assert.ok(!(await inbox(pal)).conversations.some((row) => row.with.username === "dm_quitter"));
      await expectError(await json(me.cookie, "/messages/dm_leaver"), 404, "Student not found");
      await expectError(await json(me.cookie, "/messages/dm_quitter"), 404, "Student not found");
      await expectError(await json(me.cookie, "/messages/dm_leaver", "POST", { body: "Hello?" }), 404, "Student not found");

      // The leaver still has an account but no profile, so messaging is closed to them.
      assert.equal((await inbox(leaver)).hasProfile, false);
      await expectError(await json(leaver.cookie, "/messages/dm_me"), 409, "Create your profile before sending messages.");
      // The quitter's session went with their account.
      assert.equal((await json(quitter.cookie, "/messages")).status, 401);

      // Everyone else's conversations are untouched.
      assert.ok((await conversation(me, "dm_pal")).messages.length > 0);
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
