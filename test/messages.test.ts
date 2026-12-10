import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { orderedPair } from "../src/features/friends/queries.js";
import { createSession, SESSION_COOKIE } from "../src/features/auth/sessions.js";
import {
  AUTH_TAG_BYTES,
  IV_BYTES,
  decryptMessage,
  encryptMessage,
  loadMessageKey,
  parseKey,
} from "../src/features/messages/encryption.js";
import { sentLabel } from "../src/features/messages/queries.js";
import { MESSAGE_MAX } from "../src/features/messages/messages.js";
import { createTestDatabase } from "./helpers/db.js";

test("message encryption", async (t) => {
  const key = randomBytes(32);
  const pair = { senderId: 1, receiverId: 2 };

  await t.test("decrypts back to the original text", () => {
    const text = "See you at Atkins at 7? 📚";
    const encrypted = encryptMessage(key, text, pair);
    assert.equal(encrypted.iv.length, IV_BYTES);
    assert.equal(encrypted.auth_tag.length, AUTH_TAG_BYTES);
    assert.equal(decryptMessage(key, encrypted, pair), text);
  });

  await t.test("never stores the text, and the same text encrypts differently each time", () => {
    const text = "meet me at the union";
    const first = encryptMessage(key, text, pair);
    const second = encryptMessage(key, text, pair);
    assert.ok(!first.ciphertext.includes(Buffer.from(text)));
    assert.notDeepEqual(first.iv, second.iv);
    assert.notDeepEqual(first.ciphertext, second.ciphertext);
  });

  await t.test("detects a changed ciphertext or tag", () => {
    const encrypted = encryptMessage(key, "original text", pair);
    const ciphertext = Buffer.from(encrypted.ciphertext);
    ciphertext[0] ^= 1;
    assert.throws(() => decryptMessage(key, { ...encrypted, ciphertext }, pair));
    const auth_tag = Buffer.from(encrypted.auth_tag);
    auth_tag[0] ^= 1;
    assert.throws(() => decryptMessage(key, { ...encrypted, auth_tag }, pair));
  });

  await t.test("fails with the wrong key or in another conversation", () => {
    const encrypted = encryptMessage(key, "just for you", pair);
    assert.throws(() => decryptMessage(randomBytes(32), encrypted, pair));
    assert.throws(() => decryptMessage(key, encrypted, { senderId: 1, receiverId: 3 }));
    assert.throws(() => decryptMessage(key, encrypted, { senderId: 2, receiverId: 1 }));
  });

  await t.test("reads 32-byte keys written as base64 or hex, and nothing shorter", () => {
    const raw = randomBytes(32);
    assert.deepEqual(parseKey(raw.toString("base64")), raw);
    assert.deepEqual(parseKey(raw.toString("base64url")), raw);
    assert.deepEqual(parseKey(` ${raw.toString("hex")}\n`), raw);
    assert.equal(parseKey(randomBytes(16).toString("base64")), null);
    assert.equal(parseKey("password123"), null);
  });

  await t.test("production needs a real key; development falls back to a built-in one", (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const real = randomBytes(32);
    assert.deepEqual(
      loadMessageKey({ NODE_ENV: "production", MESSAGE_ENCRYPTION_KEY: real.toString("base64") }),
      real,
    );
    assert.equal(loadMessageKey({ NODE_ENV: "production" }), null);
    assert.equal(loadMessageKey({ NODE_ENV: "production", MESSAGE_ENCRYPTION_KEY: "too-short" }), null);
    assert.equal(loadMessageKey({ MESSAGE_ENCRYPTION_KEY: "too-short" }), null);
    assert.equal(errors.mock.callCount(), 3);
    assert.equal(loadMessageKey({})?.length, 32);
  });

  await t.test("labels times in campus time", () => {
    const now = new Date("2026-12-09T20:00:00Z");
    assert.equal(sentLabel("2026-12-09T19:05:00Z", now), "2:05 PM");
    assert.equal(sentLabel("2026-12-01T19:05:00Z", now), "Dec 1, 2:05 PM");
    assert.equal(sentLabel("2025-12-01T19:05:00Z", now), "Dec 1, 2025, 2:05 PM");
  });
});

test("private messages between friends", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const app = createApp({ db });
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  async function account(username: string, withProfile = true) {
    const user = await db
      .insertInto("users")
      .values({ username, email: `${username}@charlotte.edu`, password_hash: "unused-in-this-test" })
      .returningAll()
      .executeTakeFirstOrThrow();
    const { token } = await createSession(db, user.id);
    const profile = withProfile
      ? await db
          .insertInto("profiles")
          .values({ user_id: user.id, age: 20, class: "Junior", gender: "Other", major: "Computer Science" })
          .returningAll()
          .executeTakeFirstOrThrow()
      : null;
    return { user, profile, cookie: `${SESSION_COOKIE}=${token}` };
  }
  async function befriend(a: { profile: { id: number } | null }, b: { profile: { id: number } | null }) {
    const [x, y] = orderedPair(a.profile!.id, b.profile!.id);
    await db.insertInto("friends").values({ profile_a_id: x, profile_b_id: y }).execute();
  }

  const alice = await account("msg_alice");
  const bob = await account("msg_bob");
  const carol = await account("msg_carol");
  const paused = await account("msg_paused");
  const noProfile = await account("msg_noprofile", false);
  await befriend(alice, bob);
  await befriend(alice, paused);
  await db.updateTable("profiles").set({ paused: true }).where("id", "=", paused.profile!.id).execute();

  const send = (to: string, body: unknown, cookie = alice.cookie) =>
    fetch(`${base}/messages/${to}`, {
      method: "POST",
      redirect: "manual",
      headers: { accept: "application/json", "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });
  const sendForm = (to: string, body: string, cookie = alice.cookie) =>
    fetch(`${base}/messages/${to}`, {
      method: "POST",
      redirect: "manual",
      headers: { accept: "text/html", "content-type": "application/x-www-form-urlencoded", cookie },
      body: new URLSearchParams({ body }),
    });
  const read = (to: string, cookie = alice.cookie) =>
    fetch(`${base}/messages/${to}`, { headers: { accept: "application/json", cookie } });
  const page = async (path: string, cookie = alice.cookie) => {
    const res = await fetch(`${base}${path}`, { headers: { accept: "text/html", cookie } });
    assert.equal(res.status, 200, path);
    return res.text();
  };
  const latestRow = () =>
    db.selectFrom("messages").selectAll().orderBy("id", "desc").executeTakeFirstOrThrow();

  try {
    await t.test("needs a log-in", async () => {
      const res = await fetch(`${base}/messages/msg_bob`, { redirect: "manual", headers: { accept: "text/html" } });
      assert.equal(res.status, 302);
      assert.match(res.headers.get("location") ?? "", /^\/login\?next=/);
      assert.equal((await send("msg_bob", { body: "hi" }, "")).status, 401);
    });

    await t.test("only friends can message each other", async () => {
      assert.equal((await send("msg_carol", { body: "hi" })).status, 403);
      assert.equal((await read("msg_carol")).status, 403);
      assert.equal((await send("msg_alice", { body: "hi" }, carol.cookie)).status, 403);
      assert.equal((await send("msg_nobody", { body: "hi" })).status, 404);
      assert.equal((await send("msg_alice", { body: "hi" })).status, 404);
      assert.equal((await send("not a username!", { body: "hi" })).status, 404);
      assert.equal((await send("msg_bob", { body: "hi" }, noProfile.cookie)).status, 409);
      assert.equal(Number((await db.selectFrom("messages").select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n), 0);
    });

    await t.test("saves only the encrypted message, never its text", async () => {
      const text = "Want to study for ITSC 3155 tonight?";
      const res = await send("msg_bob", { body: `  ${text}  `, sender_id: carol.profile!.id });
      assert.equal(res.status, 201);
      assert.equal((await res.json()).body, text);

      const row = await latestRow();
      assert.equal(row.sender_id, alice.profile!.id);
      assert.equal(row.receiver_id, bob.profile!.id);
      assert.equal(row.iv.length, IV_BYTES);
      assert.equal(row.auth_tag.length, AUTH_TAG_BYTES);
      const stored = JSON.stringify(row) + Buffer.from(row.ciphertext).toString("latin1");
      assert.ok(!stored.includes("ITSC 3155"), "the text must not be in the database");
      assert.ok(!stored.includes("study"), "not even part of it");
    });

    await t.test("both friends see the conversation, decrypted", async () => {
      assert.equal((await send("MSG_ALICE", { body: "Yes! Atkins at 7?" }, bob.cookie)).status, 201);
      const forAlice = await (await read("msg_bob")).json();
      assert.deepEqual(
        forAlice.messages.map((m: { body: string; mine: boolean }) => [m.body, m.mine]),
        [["Want to study for ITSC 3155 tonight?", true], ["Yes! Atkins at 7?", false]],
      );
      assert.equal(forAlice.friend.username, "msg_bob");
      assert.equal(forAlice.canSend, true);
      const forBob = await (await read("msg_alice", bob.cookie)).json();
      assert.deepEqual(
        forBob.messages.map((m: { mine: boolean }) => m.mine),
        [false, true],
      );
    });

    await t.test("the form sends the browser back to the newest message", async () => {
      const res = await sendForm("msg_bob", "<script>alert('hi')</script> see you there");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), "/messages/msg_bob#latest");
      const html = await page("/messages/msg_bob");
      assert.match(html, /see you there/);
      assert.match(html, /Messages are encrypted before they’re saved/);
      assert.ok(!html.includes("<script>alert"), "message text is escaped");
    });

    await t.test("rejects empty and too-long messages", async () => {
      assert.equal((await send("msg_bob", { body: "   " })).status, 400);
      assert.equal((await send("msg_bob", {})).status, 400);
      assert.equal((await send("msg_bob", { body: "x".repeat(MESSAGE_MAX + 1) })).status, 400);
      const res = await sendForm("msg_bob", "");
      assert.equal(res.status, 400);
      assert.match(await res.text(), /Write a message first/);
    });

    await t.test("a message changed in the database shows as unreadable", async (t) => {
      t.mock.method(console, "error", () => {});
      assert.equal((await send("msg_bob", { body: "this one gets tampered with" })).status, 201);
      const row = await latestRow();
      const ciphertext = Buffer.from(row.ciphertext);
      ciphertext[0] ^= 1;
      await db.updateTable("messages").set({ ciphertext }).where("id", "=", row.id).execute();

      const { messages } = await (await read("msg_bob")).json();
      const changed = messages.find((m: { id: number }) => m.id === row.id);
      assert.equal(changed.body, null);
      assert.ok(messages.some((m: { body: string | null }) => m.body === "Yes! Atkins at 7?"));
      assert.match(await page("/messages/msg_bob"), /couldn’t be decrypted/);
    });

    await t.test("a message moved into another conversation can't be read there", async (t) => {
      t.mock.method(console, "error", () => {});
      await befriend(carol, bob);
      assert.equal((await send("msg_bob", { body: "private to bob" })).status, 201);
      const row = await latestRow();
      await db.updateTable("messages").set({ sender_id: carol.profile!.id }).where("id", "=", row.id).execute();
      const { messages } = await (await read("msg_carol", bob.cookie)).json();
      assert.deepEqual(messages.map((m: { body: string | null }) => m.body), [null]);
    });

    await t.test("paused friends can't get new messages", async () => {
      assert.equal((await send("msg_paused", { body: "hello?" })).status, 409);
      const conversation = await (await read("msg_paused")).json();
      assert.equal(conversation.canSend, false);
      assert.match(await page("/messages/msg_paused"), /paused their profile/);
    });

    await t.test("sending is limited per student", async () => {
      for (let i = 0; i < 120; i++) app.locals.rateLimiter!.hit(`messagesPerUser:${carol.user.id}`, { max: 120, windowMs: 3_600_000 });
      const res = await send("msg_bob", { body: "one too many" }, carol.cookie);
      assert.equal(res.status, 429);
      assert.ok(res.headers.get("retry-after"));
    });

    await t.test("Friends page and a friend's profile link to the conversation", async () => {
      const friends = await page("/friends");
      assert.match(friends, /href="\/messages\/msg_bob"/);
      assert.ok(!friends.includes('href="/messages/msg_carol"'), "not friends with carol");
      await db.updateTable("profiles").set({ visibility: "campus" }).where("id", "=", bob.profile!.id).execute();
      assert.match(await page("/users/msg_bob"), /href="\/messages\/msg_bob"/);
    });

    await t.test("messages are off when production has no key", async (t) => {
      t.mock.method(console, "error", () => {});
      const saved = app.locals.messageKey;
      app.locals.messageKey = null;
      try {
        assert.equal((await read("msg_bob")).status, 503);
        assert.equal((await send("msg_bob", { body: "hi" })).status, 503);
      } finally {
        app.locals.messageKey = saved;
      }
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
