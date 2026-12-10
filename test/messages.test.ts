import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { createSession, SESSION_COOKIE } from "../src/features/auth/sessions.js";
import { orderedPair } from "../src/features/friends/queries.js";
import { PHOTO_URL } from "../src/features/profile/photo.js";
import {
  MESSAGE_BODY_MAX,
  MESSAGES_PAGE_SIZE,
  type ConversationData,
  type DirectMessage,
  type MessagesInboxData,
} from "../src/features/messages/messages.js";
import { createTestDatabase } from "./helpers/db.js";

test("direct messages", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  async function account(username: string, options: { paused?: boolean } = {}) {
    const user = await db
      .insertInto("users")
      .values({ username, email: `${username}@charlotte.edu`, password_hash: "unused" })
      .returningAll()
      .executeTakeFirstOrThrow();
    const { token } = await createSession(db, user.id);
    const profile = await db
      .insertInto("profiles")
      .values({
        user_id: user.id,
        age: 20,
        class: "Junior",
        gender: "Other",
        major: "Computer Science",
        visibility: "campus",
        paused: options.paused ?? false,
        // Uploaded photo; the image itself isn't needed for these tests.
        profile_picture: PHOTO_URL,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    return { user, profile, username, cookie: `${SESSION_COOKIE}=${token}` };
  }
  type Account = Awaited<ReturnType<typeof account>>;

  async function befriend(one: Account, other: Account) {
    const [a, b] = orderedPair(one.profile.id, other.profile.id);
    await db.insertInto("friends").values({ profile_a_id: a, profile_b_id: b }).execute();
  }

  const alice = await account("dm_alice");
  const bob = await account("dm_bob");
  const carol = await account("dm_carol");
  const dave = await account("dm_dave");
  const erin = await account("dm_erin", { paused: true });
  const frank = await account("dm_frank");
  const gina = await account("dm_gina");
  const hank = await account("dm_hank");
  // Profile ids are created in this order, so alice < bob < carol < dave.
  await befriend(alice, bob);
  await befriend(carol, alice);
  await befriend(alice, dave);
  await befriend(erin, alice);
  await befriend(gina, hank);
  // frank is not alice's friend.
  void frank;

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
    const res = await fetch(base + path, { redirect: "manual", headers: { cookie, accept: "text/html" } });
    const html = await res.text();
    assert.equal(res.status, 200, `${path}: ${html.slice(0, 300)}`);
    const payload = html.match(/<script id="page-data" type="application\/json">(.*?)<\/script>/s)?.[1];
    assert.ok(payload, path);
    return { res, html, data: JSON.parse(payload) as T };
  }
  const inbox = async (who: Account) =>
    (await page<{ messages: MessagesInboxData }>("/messages", who.cookie)).data.messages;
  const conversation = async (who: Account, path: string) =>
    (await page<{ conversation: ConversationData }>(path, who.cookie)).data.conversation;
  /** Inbox as JSON: reading it must not mark anything read. */
  const inboxJson = async (who: Account) => {
    const res = await json(who.cookie, "/messages");
    assert.equal(res.status, 200);
    return (await res.json()) as MessagesInboxData;
  };
  const summaryWith = (data: MessagesInboxData, other: Account) =>
    data.conversations.find((summary) => summary.with.username === other.username);

  /** Sends with a plain form post and returns the new message id from the redirect anchor. */
  async function send(from: Account, to: Account, body: string) {
    const res = await form(from.cookie, `/messages/${to.username}`, { body });
    assert.equal(res.status, 303, await res.clone().text());
    const location = res.headers.get("location")!;
    const match = location.match(new RegExp(`^/messages/${to.username}#message-(\\d+)$`));
    assert.ok(match, location);
    return Number(match[1]);
  }

  try {
    await t.test("before any messages, the inbox lists friends to start a conversation with", async () => {
      const { res, data } = await page<{ messages: MessagesInboxData }>("/messages", alice.cookie);
      assert.equal(res.headers.get("cache-control"), "private, no-store");
      assert.match(res.headers.get("vary") ?? "", /Accept/i);
      assert.equal(data.messages.hasProfile, true);
      assert.deepEqual(data.messages.conversations, []);
      assert.equal(data.messages.totalUnread, 0);
      // Accepted friends, sorted by username; paused erin and non-friend frank are left out.
      assert.deepEqual(
        data.messages.friends.map((friend) => friend.username),
        ["dm_bob", "dm_carol", "dm_dave"],
      );
      const bobPerson = data.messages.friends[0];
      assert.equal(bobPerson.profileId, bob.profile.id);
      assert.equal(bobPerson.profileHref, "/users/dm_bob");
      assert.equal(bobPerson.photo, "/users/dm_bob/photo");

      const empty = await conversation(alice, "/messages/dm_bob");
      assert.equal(empty.conversationId, null);
      assert.deepEqual(empty.messages, []);
      assert.equal(empty.olderHref, null);
      assert.equal(empty.canSend, true);
      assert.equal(empty.cannotSendReason, null);
      assert.equal(empty.with.username, "dm_bob");
    });

    await t.test("opening your own conversation redirects to the inbox", async () => {
      const res = await fetch(`${base}/messages/dm_alice`, {
        redirect: "manual",
        headers: { cookie: alice.cookie, accept: "text/html" },
      });
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), "/messages");
    });

    let firstId = 0;
    let secondId = 0;
    let replyId = 0;

    await t.test("sending by form redirects to the new message's anchor", async () => {
      firstId = await send(alice, bob, "  Hey Bob, study tonight?  ");
      secondId = await send(alice, bob, "Library at 7?");
      assert.ok(secondId > firstId);

      const data = await conversation(alice, "/messages/dm_bob");
      assert.ok(data.conversationId);
      assert.deepEqual(
        data.messages.map((message) => [message.id, message.body, message.fromMe]),
        [
          [firstId, "Hey Bob, study tonight?", true],
          [secondId, "Library at 7?", true],
        ],
      );
      const first = data.messages[0];
      assert.equal(new Date(first.createdAt).toISOString(), first.createdAt);
      assert.equal(first.ago, "just now");
    });

    await t.test("unread counts come from the other student's messages, and opening marks them read", async () => {
      // The sender has read their own messages.
      const aliceInbox = await inboxJson(alice);
      assert.equal(summaryWith(aliceInbox, bob)?.unread, 0);
      assert.equal(aliceInbox.totalUnread, 0);

      const bobInbox = await inboxJson(bob);
      const summary = summaryWith(bobInbox, alice);
      assert.ok(summary);
      assert.equal(summary.unread, 2);
      assert.equal(bobInbox.totalUnread, 2);
      assert.equal(summary.with.username, "dm_alice");
      assert.equal(summary.canSend, true);
      assert.equal(summary.lastMessage?.id, secondId);
      assert.equal(summary.lastMessage?.fromMe, false);
      assert.equal(summary.lastMessage?.body, "Library at 7?");
      // Reading the inbox twice does not mark anything read.
      assert.equal((await inboxJson(bob)).totalUnread, 2);

      // Bob opens the conversation: he sees alice's messages as not his.
      const data = await conversation(bob, "/messages/dm_alice");
      assert.deepEqual(
        data.messages.map((message) => [message.id, message.fromMe]),
        [
          [firstId, false],
          [secondId, false],
        ],
      );
      const after = await inboxJson(bob);
      assert.equal(summaryWith(after, alice)?.unread, 0);
      assert.equal(after.totalUnread, 0);
    });

    await t.test("replying over JSON returns the message, and only the viewer's read marker moves", async () => {
      const res = await json(bob.cookie, "/messages/dm_alice", "POST", { body: "Sure, see you there" });
      assert.equal(res.status, 201);
      const reply = (await res.json()) as DirectMessage;
      assert.equal(reply.body, "Sure, see you there");
      assert.equal(reply.fromMe, true);
      assert.equal(typeof reply.createdAt, "string");
      replyId = reply.id;
      assert.ok(replyId > secondId);

      assert.equal(summaryWith(await inboxJson(alice), bob)?.unread, 1);
      // Bob opening the conversation again doesn't read it for alice.
      await conversation(bob, "/messages/dm_alice");
      assert.equal(summaryWith(await inboxJson(alice), bob)?.unread, 1);
      assert.equal((await inboxJson(bob)).totalUnread, 0);

      // Alice sees the whole thread oldest first, with her own messages flagged.
      const { html, data } = await page<{ conversation: ConversationData }>("/messages/dm_bob", alice.cookie);
      assert.deepEqual(
        data.conversation.messages.map((message) => [message.id, message.fromMe]),
        [
          [firstId, true],
          [secondId, true],
          [replyId, false],
        ],
      );
      assert.match(html, new RegExp(`id="message-${replyId}"`));
      assert.match(html, /Sure, see you there/);
      const aliceInbox = await inboxJson(alice);
      assert.equal(summaryWith(aliceInbox, bob)?.unread, 0);
      assert.equal(aliceInbox.totalUnread, 0);
      // Bob has nothing new from alice since he last read.
      assert.equal((await inboxJson(bob)).totalUnread, 0);
    });

    await t.test("the inbox puts the most recent activity first and sums unread counts", async () => {
      await send(alice, carol, "Hi Carol!");
      let data = await inbox(alice);
      assert.deepEqual(
        data.conversations.map((summary) => summary.with.username),
        ["dm_carol", "dm_bob"],
      );
      // Friends with a conversation are no longer offered to start one.
      assert.deepEqual(data.friends.map((friend) => friend.username), ["dm_dave"]);

      await send(bob, alice, "Bringing snacks");
      await send(bob, alice, "And notes");
      await send(carol, alice, "Hey!");
      await send(bob, alice, "Running late");
      data = await inbox(alice);
      assert.deepEqual(
        data.conversations.map((summary) => summary.with.username),
        ["dm_bob", "dm_carol"],
      );
      assert.equal(summaryWith(data, bob)?.unread, 3);
      assert.equal(summaryWith(data, carol)?.unread, 1);
      assert.equal(data.totalUnread, 4);
      assert.equal(summaryWith(data, bob)?.lastMessage?.body, "Running late");

      // Opening one conversation clears only its count.
      await conversation(alice, "/messages/dm_carol");
      data = await inboxJson(alice);
      assert.equal(summaryWith(data, bob)?.unread, 3);
      assert.equal(summaryWith(data, carol)?.unread, 0);
      assert.equal(data.totalUnread, 3);
      // Reading doesn't change the order; only new messages do.
      assert.deepEqual(
        data.conversations.map((summary) => summary.with.username),
        ["dm_bob", "dm_carol"],
      );
      await send(alice, carol, "Lunch?");
      data = await inboxJson(alice);
      assert.deepEqual(
        data.conversations.map((summary) => summary.with.username),
        ["dm_carol", "dm_bob"],
      );
      await conversation(alice, "/messages/dm_bob");
      assert.equal((await inboxJson(alice)).totalUnread, 0);
    });

    await t.test("long conversations page with ?before and olderHref", async () => {
      // Start the conversation through the app, then add enough history directly.
      const startId = await send(gina, hank, "Message 0");
      const { conversation_id } = await db
        .selectFrom("messages")
        .select("conversation_id")
        .where("id", "=", startId)
        .executeTakeFirstOrThrow();
      const total = 2 * MESSAGES_PAGE_SIZE + 20;
      await db
        .insertInto("messages")
        .values(
          Array.from({ length: total - 1 }, (_, i) => ({
            conversation_id,
            sender_id: i % 2 === 0 ? hank.profile.id : gina.profile.id,
            body: `Message ${i + 1}`,
          })),
        )
        .execute();
      const ids = (
        await db
          .selectFrom("messages")
          .select("id")
          .where("conversation_id", "=", conversation_id)
          .orderBy("id", "asc")
          .execute()
      ).map((row) => row.id);
      assert.equal(ids.length, total);

      const ascending = (messages: DirectMessage[]) =>
        messages.every((message, i) => i === 0 || messages[i - 1].id < message.id);

      // Newest page first.
      const { html, data } = await page<{ conversation: ConversationData }>("/messages/dm_hank", gina.cookie);
      const first = data.conversation;
      assert.equal(first.messages.length, MESSAGES_PAGE_SIZE);
      assert.ok(ascending(first.messages));
      assert.deepEqual(first.messages.map((m) => m.id), ids.slice(-MESSAGES_PAGE_SIZE));
      assert.equal(first.messages.at(-1)!.body, `Message ${total - 1}`);
      assert.equal(first.olderHref, `/messages/dm_hank?before=${first.messages[0].id}`);
      assert.ok(html.includes(`href="/messages/dm_hank?before=${first.messages[0].id}"`));
      // fromMe follows the sender: the last insert (i = total - 2, even) is hank's.
      assert.equal(first.messages.at(-1)!.fromMe, false);
      assert.equal(first.messages.at(-2)!.fromMe, true);

      const second = await conversation(gina, first.olderHref!);
      assert.equal(second.messages.length, MESSAGES_PAGE_SIZE);
      assert.ok(ascending(second.messages));
      assert.deepEqual(
        second.messages.map((m) => m.id),
        ids.slice(-2 * MESSAGES_PAGE_SIZE, -MESSAGES_PAGE_SIZE),
      );
      assert.equal(second.olderHref, `/messages/dm_hank?before=${second.messages[0].id}`);

      const third = await conversation(gina, second.olderHref!);
      assert.equal(third.messages.length, 20);
      assert.deepEqual(third.messages.map((m) => m.id), ids.slice(0, 20));
      assert.equal(third.messages[0].body, "Message 0");
      assert.equal(third.messages[0].fromMe, true);
      assert.equal(third.olderHref, null);

      // Exactly one page left still has no older link.
      const exact = await conversation(gina, `/messages/dm_hank?before=${ids[MESSAGES_PAGE_SIZE]}`);
      assert.deepEqual(exact.messages.map((m) => m.id), ids.slice(0, MESSAGES_PAGE_SIZE));
      assert.equal(exact.olderHref, null);

      // JSON answers with the same page.
      const res = await json(gina.cookie, first.olderHref!);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("cache-control"), "private, no-store");
      const fromJson = (await res.json()) as ConversationData;
      assert.deepEqual(fromJson.messages.map((m) => m.id), second.messages.map((m) => m.id));

      // An invalid ?before is ignored: the newest page shows.
      for (const before of ["abc", "0", "-5", "1.5", "99999999999", ""]) {
        const ignored = await conversation(gina, `/messages/dm_hank?before=${encodeURIComponent(before)}`);
        assert.deepEqual(
          ignored.messages.map((m) => m.id),
          ids.slice(-MESSAGES_PAGE_SIZE),
          `before=${before}`,
        );
        assert.equal(ignored.olderHref, first.olderHref, `before=${before}`);
      }

      // Hank opening an older page still reads the whole conversation.
      assert.ok((await inboxJson(hank)).totalUnread > 0);
      await conversation(hank, `/messages/dm_gina?before=${ids[30]}`);
      assert.equal((await inboxJson(hank)).totalUnread, 0);
    });

    await t.test("paging is exact at the page-size boundaries", async () => {
      /** A conversation with `count` messages between two new friends; returns its ids, oldest first. */
      async function conversationOf(prefix: string, count: number) {
        const one = await account(`${prefix}_a`);
        const two = await account(`${prefix}_b`);
        await befriend(one, two);
        const startId = await send(one, two, "Message 0");
        const { conversation_id } = await db
          .selectFrom("messages")
          .select("conversation_id")
          .where("id", "=", startId)
          .executeTakeFirstOrThrow();
        if (count > 1)
          await db
            .insertInto("messages")
            .values(
              Array.from({ length: count - 1 }, (_, i) => ({
                conversation_id,
                sender_id: one.profile.id,
                body: `Message ${i + 1}`,
              })),
            )
            .execute();
        const ids = (
          await db
            .selectFrom("messages")
            .select("id")
            .where("conversation_id", "=", conversation_id)
            .orderBy("id", "asc")
            .execute()
        ).map((row) => row.id);
        return { one, two, ids };
      }

      // Exactly one page: no older link.
      const full = await conversationOf("dm_fifty", MESSAGES_PAGE_SIZE);
      const fullPage = await conversation(full.one, `/messages/${full.two.username}`);
      assert.equal(fullPage.messages.length, MESSAGES_PAGE_SIZE);
      assert.equal(fullPage.olderHref, null);

      // One more than a page: the second page holds just the oldest message.
      const over = await conversationOf("dm_fiftyone", MESSAGES_PAGE_SIZE + 1);
      const path = `/messages/${over.two.username}`;
      const newest = await page<{ conversation: ConversationData }>(path, over.one.cookie);
      assert.equal(newest.data.conversation.messages.length, MESSAGES_PAGE_SIZE);
      assert.equal(newest.data.conversation.olderHref, `${path}?before=${over.ids[1]}`);
      // The newest page has no link to itself.
      assert.doesNotMatch(newest.html, /Newest messages/);
      const older = await page<{ conversation: ConversationData }>(
        newest.data.conversation.olderHref!,
        over.one.cookie,
      );
      assert.deepEqual(older.data.conversation.messages.map((m) => m.id), [over.ids[0]]);
      assert.equal(older.data.conversation.olderHref, null);
      // An older page links back to the newest one.
      assert.ok(older.html.includes(`href="${path}">Newest messages`));

      // Nothing before the oldest message: an empty page.
      const empty = await conversation(over.one, `${path}?before=${over.ids[0]}`);
      assert.deepEqual(empty.messages, []);
      assert.equal(empty.olderHref, null);

      // Deleting from an older page returns to that page.
      const res = await form(over.one.cookie, `${path}/messages/${over.ids[0]}/delete`, {
        before: String(over.ids[1]),
      });
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), `${path}?deleted=1&before=${over.ids[1]}`);
      // An invalid before is ignored.
      const plain = await form(over.one.cookie, `${path}/messages/${over.ids[1]}/delete`, { before: "abc" });
      assert.equal(plain.headers.get("location"), `${path}?deleted=1`);
    });

    await t.test("message length counts characters, not UTF-16 units", async () => {
      // 2000 emoji are 4000 UTF-16 units but 2000 characters, as the database counts them.
      const fits = await json(alice.cookie, "/messages/dm_bob", "POST", { body: "\u{1F600}".repeat(MESSAGE_BODY_MAX) });
      assert.equal(fits.status, 201, await fits.clone().text());
      const tooLong = await json(alice.cookie, "/messages/dm_bob", "POST", {
        body: "\u{1F600}".repeat(MESSAGE_BODY_MAX + 1),
      });
      assert.equal(tooLong.status, 400);
      assert.deepEqual(await tooLong.json(), { errors: { body: "Keep messages under 2000 characters." } });
    });

    await t.test("students can delete their own messages by form or DELETE", async () => {
      const keep = await send(alice, bob, "Keep this one");
      const viaForm = await send(alice, bob, "Oops, wrong chat");
      const viaDelete = await send(alice, bob, "Also a typo");

      const res = await form(alice.cookie, `/messages/dm_bob/messages/${viaForm}/delete`, {});
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), "/messages/dm_bob?deleted=1");
      const { html, data } = await page<{ conversation: ConversationData; notice?: string }>(
        "/messages/dm_bob?deleted=1",
        alice.cookie,
      );
      assert.match(html, /Message deleted\./);
      const shown = data.conversation.messages.map((m) => m.id);
      assert.ok(!shown.includes(viaForm));
      assert.ok(shown.includes(keep));
      assert.ok(shown.includes(viaDelete));
      // Without ?deleted=1 there's no notice.
      assert.doesNotMatch((await page("/messages/dm_bob", alice.cookie)).html, /Message deleted\./);

      const deleted = await json(alice.cookie, `/messages/dm_bob/messages/${viaDelete}`, "DELETE");
      assert.equal(deleted.status, 200);
      assert.deepEqual(await deleted.json(), { message: "Message deleted" });
      const after = await conversation(alice, "/messages/dm_bob");
      assert.ok(!after.messages.some((m) => m.id === viaDelete));
      assert.equal(after.messages.at(-1)!.id, keep);
      // Bob no longer sees either one.
      const bobView = await conversation(bob, "/messages/dm_alice");
      assert.ok(!bobView.messages.some((m) => m.id === viaForm || m.id === viaDelete));
      assert.ok(bobView.messages.some((m) => m.id === keep));

      // Deleting it again is a missing message.
      assert.equal((await json(alice.cookie, `/messages/dm_bob/messages/${viaDelete}`, "DELETE")).status, 404);
      assert.equal((await form(alice.cookie, `/messages/dm_bob/messages/${viaForm}/delete`, {})).status, 404);
    });

    await t.test("students can't delete the other student's messages or reach across conversations", async () => {
      const mine = await send(alice, bob, "Bob can't delete this");
      const exists = async () =>
        !!(await db.selectFrom("messages").select("id").where("id", "=", mine).executeTakeFirst());

      // Bob is in the conversation, but the message isn't his.
      const byForm = await form(bob.cookie, `/messages/dm_alice/messages/${mine}/delete`, {});
      assert.equal(byForm.status, 404);
      const byDelete = await json(bob.cookie, `/messages/dm_alice/messages/${mine}`, "DELETE");
      assert.equal(byDelete.status, 404);
      assert.deepEqual(await byDelete.json(), { error: "Message not found" });
      assert.ok(await exists());

      // Alice's own message, but addressed through the wrong conversation.
      assert.equal((await json(alice.cookie, `/messages/dm_carol/messages/${mine}`, "DELETE")).status, 404);
      assert.equal((await form(alice.cookie, `/messages/dm_carol/messages/${mine}/delete`, {})).status, 404);
      // A student outside the conversation can't delete it either.
      assert.equal((await json(frank.cookie, `/messages/dm_alice/messages/${mine}`, "DELETE")).status, 404);
      assert.ok(await exists());

      // Invalid ids are missing messages, not bad requests.
      for (const id of ["abc", "0", "-1", "1.5", "99999999999", "999999"]) {
        const res = await json(alice.cookie, `/messages/dm_bob/messages/${id}`, "DELETE");
        assert.equal(res.status, 404, id);
        assert.equal(
          (await form(alice.cookie, `/messages/dm_bob/messages/${id}/delete`, {})).status,
          404,
          id,
        );
      }
      assert.ok(await exists());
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
