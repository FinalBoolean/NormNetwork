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
  type ConversationData,
  type DirectMessage,
  type MessagePerson,
  type MessagesInboxData,
} from "../src/features/messages/messages.js";
import { createTestDatabase } from "./helpers/db.js";

// The direct messages API: JSON shapes, validation, the hourly limit, caching,
// database constraints, races, and cross-site protection.
test("direct messages API", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  async function account(username: string, options: { profile?: boolean } = {}) {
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
              visibility: "campus",
              profile_picture: PHOTO_URL,
            })
            .returningAll()
            .executeTakeFirstOrThrow();
    return { user, profile, cookie: `${SESSION_COOKIE}=${token}` };
  }
  type Account = Awaited<ReturnType<typeof account>>;

  async function befriend(one: Account, two: Account) {
    const [a, b] = orderedPair(one.profile!.id, two.profile!.id);
    await db.insertInto("friends").values({ profile_a_id: a, profile_b_id: b }).execute();
  }

  const form = (cookie: string, path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
    fetch(base + path, {
      method: "POST",
      redirect: "manual",
      headers: { cookie, accept: "text/html", "content-type": "application/x-www-form-urlencoded", ...headers },
      body: new URLSearchParams(fields),
    });
  const json = (cookie: string, path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
    fetch(base + path, {
      method,
      redirect: "manual",
      headers: {
        cookie,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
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
  async function send(from: Account, to: Account, body: string) {
    const res = await json(from.cookie, `/messages/${to.user.username}`, "POST", { body });
    assert.equal(res.status, 201, await res.clone().text());
    return (await res.json()) as DirectMessage;
  }
  const messageCount = async () =>
    Number((await db.selectFrom("messages").select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n);

  function assertIso(value: unknown, label: string) {
    assert.equal(typeof value, "string", label);
    assert.equal(new Date(value as string).toISOString(), value, `${label} is ISO 8601`);
  }
  function assertMessage(message: DirectMessage, label = "message") {
    assert.deepEqual(Object.keys(message).sort(), ["ago", "body", "createdAt", "fromMe", "id"], label);
    assert.ok(Number.isInteger(message.id) && message.id > 0, `${label}.id`);
    assert.equal(typeof message.body, "string");
    assert.equal(typeof message.fromMe, "boolean");
    assertIso(message.createdAt, `${label}.createdAt`);
    assert.equal(typeof message.ago, "string");
  }
  function assertPerson(person: MessagePerson, label = "person") {
    assert.deepEqual(Object.keys(person).sort(), ["photo", "profileHref", "profileId", "username"], label);
    assert.ok(Number.isInteger(person.profileId));
    assert.equal(typeof person.username, "string");
    assert.ok(person.photo === null || typeof person.photo === "string");
    assert.ok(person.profileHref === null || typeof person.profileHref === "string");
  }

  const alice = await account("dm_alice");
  const bob = await account("dm_bob");
  const carol = await account("dm_carol");
  const stranger = await account("dm_stranger");
  const noProfile = await account("dm_noprofile", { profile: false });
  const spammer = await account("dm_spammer");
  const spamTarget = await account("dm_spam_target");
  const racerOne = await account("dm_racer_one");
  const racerTwo = await account("dm_racer_two");
  await befriend(alice, bob);
  await befriend(alice, carol);
  await befriend(spammer, spamTarget);
  await befriend(racerOne, racerTwo);

  try {
    await t.test("sending answers 201 with a DirectMessage", async () => {
      const res = await json(alice.cookie, `/messages/${bob.user.username}`, "POST", { body: "  Hey Bob!  " });
      assert.equal(res.status, 201);
      assert.match(res.headers.get("content-type") ?? "", /application\/json/);
      const message = (await res.json()) as DirectMessage;
      assertMessage(message);
      assert.equal(message.body, "Hey Bob!");
      assert.equal(message.fromMe, true);
      assert.equal(message.ago, "just now");
      assert.ok(Math.abs(Date.parse(message.createdAt) - Date.now()) < 60_000);

      const row = await db.selectFrom("messages").selectAll().where("id", "=", message.id).executeTakeFirstOrThrow();
      assert.equal(row.sender_id, alice.profile!.id);
      assert.equal(row.body, "Hey Bob!");
    });

    await t.test("GET /messages/:username answers ConversationData", async () => {
      await send(bob, alice, "Hi Alice");
      const res = await json(alice.cookie, `/messages/${bob.user.username}`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as ConversationData;
      assert.deepEqual(
        Object.keys(data).sort(),
        ["canSend", "cannotSendReason", "conversationId", "messages", "olderHref", "with"],
      );
      assertPerson(data.with, "with");
      assert.equal(data.with.username, bob.user.username);
      assert.equal(data.with.profileId, bob.profile!.id);
      assert.ok(Number.isInteger(data.conversationId));
      assert.equal(data.canSend, true);
      assert.equal(data.cannotSendReason, null);
      assert.equal(data.olderHref, null);
      assert.deepEqual(
        data.messages.map((m) => [m.body, m.fromMe]),
        [["Hey Bob!", true], ["Hi Alice", false]],
      );
      data.messages.forEach((m, i) => assertMessage(m, `messages[${i}]`));
      assert.ok(data.messages[0].id < data.messages[1].id, "oldest first");
    });

    await t.test("a friend with no conversation yet gets an empty ConversationData", async () => {
      const res = await json(alice.cookie, `/messages/${carol.user.username}`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as ConversationData;
      assert.equal(data.conversationId, null);
      assert.deepEqual(data.messages, []);
      assert.equal(data.olderHref, null);
      assert.equal(data.canSend, true);
      assert.equal(data.cannotSendReason, null);
      assertPerson(data.with);
      // Looking doesn't create a conversation.
      const [a, b] = orderedPair(alice.profile!.id, carol.profile!.id);
      const rows = await db
        .selectFrom("conversations")
        .selectAll()
        .where("profile_a_id", "=", a)
        .where("profile_b_id", "=", b)
        .execute();
      assert.equal(rows.length, 0);
    });

    await t.test("non-friends can be viewed but not messaged", async () => {
      const res = await json(alice.cookie, `/messages/${stranger.user.username}`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as ConversationData;
      assert.equal(data.canSend, false);
      assert.equal(data.cannotSendReason, "You can only message friends and dating matches.");
      const sent = await json(alice.cookie, `/messages/${stranger.user.username}`, "POST", { body: "Hello?" });
      assert.equal(sent.status, 403);
      assert.deepEqual(await sent.json(), { error: "You can only message friends and dating matches." });
    });

    await t.test("GET /messages answers MessagesInboxData", async () => {
      // Bob's reply marked Alice's first message read; this one is new to him.
      await send(alice, bob, "Are you free later?");
      const res = await json(bob.cookie, "/messages");
      assert.equal(res.status, 200);
      const data = (await res.json()) as MessagesInboxData;
      assert.deepEqual(Object.keys(data).sort(), ["conversations", "friends", "hasProfile", "matches", "totalUnread"]);
      assert.equal(data.hasProfile, true);
      assert.equal(typeof data.totalUnread, "number");
      assert.equal(data.conversations.length, 1);
      const summary = data.conversations[0];
      assert.deepEqual(Object.keys(summary).sort(), ["canSend", "id", "lastMessage", "unread", "with"]);
      assert.ok(Number.isInteger(summary.id));
      assertPerson(summary.with, "summary.with");
      assert.equal(summary.with.username, alice.user.username);
      assert.equal(summary.canSend, true);
      assert.ok(summary.lastMessage);
      assertMessage(summary.lastMessage, "lastMessage");
      assert.equal(summary.lastMessage.body, "Are you free later?");
      assert.equal(summary.lastMessage.fromMe, false);
      assert.equal(summary.unread, 1);
      assert.equal(data.totalUnread, 1);
      assert.deepEqual(data.friends, []);

      const aliceInbox = (await (await json(alice.cookie, "/messages")).json()) as MessagesInboxData;
      // Alice opened the conversation and then sent the newest message, so it's read.
      assert.equal(aliceInbox.totalUnread, 0);
      assert.deepEqual(aliceInbox.friends.map((f) => f.username), [carol.user.username]);
      aliceInbox.friends.forEach((f) => assertPerson(f, "friend"));
    });

    await t.test("an inbox without a profile has hasProfile false", async () => {
      const res = await json(noProfile.cookie, "/messages");
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { hasProfile: false, conversations: [], friends: [], matches: [], totalUnread: 0 });
      const other = await json(noProfile.cookie, `/messages/${alice.user.username}`);
      assert.equal(other.status, 409);
      assert.deepEqual(await other.json(), { error: "Create your profile before sending messages." });
    });

    await t.test("page data for HTML pages uses ISO dates too", async () => {
      const inbox = await page<{ messages: MessagesInboxData }>("/messages", bob.cookie);
      assert.equal(inbox.res.status, 200);
      assert.equal(inbox.data.messages.hasProfile, true);
      assertIso(inbox.data.messages.conversations[0].lastMessage?.createdAt, "inbox lastMessage.createdAt");

      const convo = await page<{ conversation: ConversationData }>(`/messages/${alice.user.username}`, bob.cookie);
      assert.equal(convo.res.status, 200);
      assert.equal(convo.data.conversation.with.username, alice.user.username);
      convo.data.conversation.messages.forEach((m, i) => assertMessage(m, `page messages[${i}]`));
    });

    await t.test("empty and whitespace-only messages are rejected", async () => {
      const before = await messageCount();
      for (const body of ["", "   ", "\n\t \r\n"]) {
        const res = await json(alice.cookie, `/messages/${bob.user.username}`, "POST", { body });
        assert.equal(res.status, 400, JSON.stringify(body));
        assert.deepEqual(await res.json(), { errors: { body: "Write a message." } });
      }
      const missing = await json(alice.cookie, `/messages/${bob.user.username}`, "POST", {});
      assert.equal(missing.status, 400);
      assert.deepEqual(await missing.json(), { errors: { body: "Write a message." } });
      const notText = await json(alice.cookie, `/messages/${bob.user.username}`, "POST", { body: 42 });
      assert.equal(notText.status, 400);
      assert.equal(await messageCount(), before);
    });

    await t.test("2000 characters are allowed and 2001 are not", async () => {
      const exact = await send(alice, bob, "x".repeat(MESSAGE_BODY_MAX));
      assert.equal(exact.body.length, 2000);
      // Surrounding whitespace is trimmed before counting.
      const padded = await send(alice, bob, `   ${"y".repeat(MESSAGE_BODY_MAX)}   `);
      assert.equal(padded.body, "y".repeat(MESSAGE_BODY_MAX));

      const before = await messageCount();
      const res = await json(alice.cookie, `/messages/${bob.user.username}`, "POST", {
        body: "z".repeat(MESSAGE_BODY_MAX + 1),
      });
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { errors: { body: "Keep messages under 2000 characters." } });
      assert.equal(await messageCount(), before);
    });

    await t.test("an invalid HTML form re-renders the conversation with the typed text", async () => {
      const tooLong = "Kept draft " + "w".repeat(MESSAGE_BODY_MAX);
      const res = await form(alice.cookie, `/messages/${bob.user.username}`, { body: tooLong });
      assert.equal(res.status, 400);
      assert.equal(res.headers.get("cache-control"), "private, no-store");
      const html = await res.text();
      assert.match(html, /Keep messages under 2000 characters\./);
      assert.ok(html.includes(tooLong), "the typed body is kept");
      const payload = html.match(/<script id="page-data" type="application\/json">(.*?)<\/script>/s)?.[1];
      assert.ok(payload);
      const data = JSON.parse(payload) as { conversation: ConversationData };
      assert.equal(data.conversation.with.username, bob.user.username);

      const blank = await form(alice.cookie, `/messages/${bob.user.username}`, { body: "   " });
      assert.equal(blank.status, 400);
      assert.match(await blank.text(), /Write a message\./);
    });

    await t.test("a valid HTML form redirects to the new message", async () => {
      const res = await form(alice.cookie, `/messages/${bob.user.username}`, { body: "Sent from a form" });
      assert.equal(res.status, 303);
      const location = res.headers.get("location") ?? "";
      const match = location.match(/^\/messages\/dm_bob#message-(\d+)$/);
      assert.ok(match, location);
      const row = await db
        .selectFrom("messages")
        .selectAll()
        .where("id", "=", Number(match[1]))
        .executeTakeFirstOrThrow();
      assert.equal(row.body, "Sent from a form");
    });

    await t.test("120 messages an hour, then 429; validation errors don't count", async () => {
      const path = `/messages/${spamTarget.user.username}`;
      for (let i = 0; i < 10; i++) {
        const bad = await json(spammer.cookie, path, "POST", { body: " " });
        assert.equal(bad.status, 400);
      }
      for (let i = 0; i < 120; i++) {
        const res = await json(spammer.cookie, path, "POST", { body: `Message ${i}` });
        assert.equal(res.status, 201, `message ${i}: ${await res.clone().text()}`);
      }
      const before = await messageCount();
      const blocked = await json(spammer.cookie, path, "POST", { body: "One too many" });
      assert.equal(blocked.status, 429);
      const wait = Number(blocked.headers.get("retry-after"));
      assert.ok(wait > 0 && wait <= 3600, `Retry-After ${wait}`);
      assert.equal(blocked.headers.get("cache-control"), "private, no-store");
      assert.deepEqual(await blocked.json(), {
        error: "You've sent a lot of messages this hour. Try again later.",
      });
      const blockedForm = await form(spammer.cookie, path, { body: "Still too many" });
      assert.equal(blockedForm.status, 429);
      assert.ok(Number(blockedForm.headers.get("retry-after")) > 0);
      assert.equal(await messageCount(), before, "nothing was sent while limited");

      // Validation still answers 400 while limited.
      assert.equal((await json(spammer.cookie, path, "POST", { body: "" })).status, 400);
      // Other students are unaffected.
      await send(spamTarget, spammer, "I'm not limited");
    });

    await t.test("every /messages response is private and not cached", async () => {
      const [aliceBob] = await db
        .selectFrom("messages")
        .select("id")
        .where("sender_id", "=", alice.profile!.id)
        .orderBy("id", "desc")
        .limit(1)
        .execute();
      const responses: [string, Response][] = [
        ["inbox html", await fetch(`${base}/messages`, { headers: { cookie: alice.cookie, accept: "text/html" } })],
        ["inbox json", await json(alice.cookie, "/messages")],
        ["logged-out html", await fetch(`${base}/messages`, { redirect: "manual", headers: { accept: "text/html" } })],
        ["logged-out json", await json("", "/messages")],
        ["conversation html", await fetch(`${base}/messages/dm_bob`, { headers: { cookie: alice.cookie } })],
        ["conversation json", await json(alice.cookie, "/messages/dm_bob")],
        ["self redirect", await fetch(`${base}/messages/dm_alice`, { redirect: "manual", headers: { cookie: alice.cookie, accept: "text/html" } })],
        ["self json", await json(alice.cookie, "/messages/dm_alice")],
        ["unknown student", await json(alice.cookie, "/messages/dm_nobody")],
        ["no profile", await json(noProfile.cookie, "/messages/dm_alice")],
        ["sent json", await json(alice.cookie, "/messages/dm_bob", "POST", { body: "cache check" })],
        ["sent form", await form(alice.cookie, "/messages/dm_bob", { body: "cache check form" })],
        ["invalid json", await json(alice.cookie, "/messages/dm_bob", "POST", { body: "" })],
        ["not friends", await json(alice.cookie, "/messages/dm_stranger", "POST", { body: "hi" })],
        ["delete missing", await json(alice.cookie, "/messages/dm_bob/messages/999999", "DELETE")],
        ["delete bad id", await json(alice.cookie, "/messages/dm_bob/messages/abc", "DELETE")],
        ["delete json", await json(alice.cookie, `/messages/dm_bob/messages/${aliceBob.id}`, "DELETE")],
        ["deleted notice", await fetch(`${base}/messages/dm_bob?deleted=1`, { headers: { cookie: alice.cookie } })],
      ];
      for (const [label, res] of responses) {
        assert.equal(res.headers.get("cache-control"), "private, no-store", label);
        assert.match(res.headers.get("vary") ?? "", /Accept/i, label);
        await res.arrayBuffer();
      }
      assert.deepEqual(
        responses.map(([label, res]) => [label, res.status]),
        [
          ["inbox html", 200],
          ["inbox json", 200],
          ["logged-out html", 302],
          ["logged-out json", 401],
          ["conversation html", 200],
          ["conversation json", 200],
          ["self redirect", 303],
          ["self json", 400],
          ["unknown student", 404],
          ["no profile", 409],
          ["sent json", 201],
          ["sent form", 303],
          ["invalid json", 400],
          ["not friends", 403],
          ["delete missing", 404],
          ["delete bad id", 404],
          ["delete json", 200],
          ["deleted notice", 200],
        ],
      );
    });

    await t.test("the database enforces pair order, one conversation per pair, and body length", async () => {
      const [low, high] = orderedPair(bob.profile!.id, carol.profile!.id);
      await assert.rejects(
        db.insertInto("conversations").values({ profile_a_id: high, profile_b_id: low }).execute(),
        /conversations_pair_order_check|check constraint/,
      );
      await assert.rejects(
        db.insertInto("conversations").values({ profile_a_id: low, profile_b_id: low }).execute(),
        /conversations_pair_order_check|check constraint/,
      );
      const conversation = await db
        .insertInto("conversations")
        .values({ profile_a_id: low, profile_b_id: high })
        .returningAll()
        .executeTakeFirstOrThrow();
      assert.equal(conversation.profile_a_last_read, 0);
      assert.equal(conversation.profile_b_last_read, 0);
      await assert.rejects(
        db.insertInto("conversations").values({ profile_a_id: low, profile_b_id: high }).execute(),
        /conversations_pair_unique|duplicate key/,
      );

      const insert = (body: string) =>
        db
          .insertInto("messages")
          .values({ conversation_id: conversation.id, sender_id: low, body })
          .execute();
      await insert("z".repeat(MESSAGE_BODY_MAX));
      for (const body of ["", "    ", "z".repeat(MESSAGE_BODY_MAX + 1)])
        await assert.rejects(insert(body), /messages_body_check|check constraint/, `body of ${body.length}`);

      await db.deleteFrom("conversations").where("id", "=", conversation.id).execute();
      assert.equal(
        (await db.selectFrom("messages").select("id").where("conversation_id", "=", conversation.id).execute()).length,
        0,
        "messages go with their conversation",
      );
    });

    await t.test("first messages sent at once from both sides share one conversation", async () => {
      const results = await Promise.all([
        json(racerOne.cookie, `/messages/${racerTwo.user.username}`, "POST", { body: "Hi from one" }),
        json(racerTwo.cookie, `/messages/${racerOne.user.username}`, "POST", { body: "Hi from two" }),
        json(racerOne.cookie, `/messages/${racerTwo.user.username}`, "POST", { body: "Again from one" }),
        json(racerTwo.cookie, `/messages/${racerOne.user.username}`, "POST", { body: "Again from two" }),
      ]);
      for (const res of results) assert.equal(res.status, 201, await res.text());
      const [a, b] = orderedPair(racerOne.profile!.id, racerTwo.profile!.id);
      const conversations = await db
        .selectFrom("conversations")
        .selectAll()
        .where("profile_a_id", "=", a)
        .where("profile_b_id", "=", b)
        .execute();
      assert.equal(conversations.length, 1);
      const messages = await db
        .selectFrom("messages")
        .select("body")
        .where("conversation_id", "=", conversations[0].id)
        .execute();
      assert.equal(messages.length, 4);

      const data = (await (await json(racerOne.cookie, `/messages/${racerTwo.user.username}`)).json()) as ConversationData;
      assert.equal(data.conversationId, conversations[0].id);
      assert.equal(data.messages.length, 4);
    });

    await t.test("cross-site form posts are rejected like other forms", async () => {
      const [mine] = await db
        .selectFrom("messages")
        .select("id")
        .where("sender_id", "=", alice.profile!.id)
        .orderBy("id", "desc")
        .limit(1)
        .execute();
      const before = await messageCount();
      for (const headers of [
        { "sec-fetch-site": "cross-site" },
        { "sec-fetch-site": "same-site" },
        { origin: "https://evil.example" },
      ] as Record<string, string>[]) {
        const label = JSON.stringify(headers);
        const sent = await form(alice.cookie, `/messages/${bob.user.username}`, { body: "Forged" }, headers);
        assert.equal(sent.status, 403, label);
        assert.match(await sent.text(), /Cross-site requests are not allowed/);
        const sentJson = await json(alice.cookie, `/messages/${bob.user.username}`, "POST", { body: "Forged" }, headers);
        assert.equal(sentJson.status, 403, label);
        assert.deepEqual(await sentJson.json(), { error: "Cross-site requests are not allowed." });
        const removed = await form(alice.cookie, `/messages/${bob.user.username}/messages/${mine.id}/delete`, {}, headers);
        assert.equal(removed.status, 403, label);
        const removedJson = await json(alice.cookie, `/messages/${bob.user.username}/messages/${mine.id}`, "DELETE", undefined, headers);
        assert.equal(removedJson.status, 403, label);
      }
      assert.equal(await messageCount(), before, "nothing was sent or deleted");

      // Same-origin browser posts still work.
      const host = new URL(base).host;
      for (const headers of [{ "sec-fetch-site": "same-origin" }, { origin: `http://${host}` }] as Record<string, string>[]) {
        const res = await form(alice.cookie, `/messages/${bob.user.username}`, { body: "Legit" }, headers);
        assert.equal(res.status, 303, JSON.stringify(headers));
      }
      const removed = await form(
        alice.cookie,
        `/messages/${bob.user.username}/messages/${mine.id}/delete`,
        {},
        { "sec-fetch-site": "same-origin" },
      );
      assert.equal(removed.status, 303);
      assert.equal(removed.headers.get("location"), `/messages/${bob.user.username}?deleted=1`);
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
