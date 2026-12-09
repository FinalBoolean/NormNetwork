import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { hashPassword } from "../src/features/auth/passwords.js";
import { createSession, deleteExpiredSessions, SESSION_COOKIE } from "../src/features/auth/sessions.js";
import { createTestDatabase } from "./helpers/db.js";

const PASSWORD = "correct horse battery";

test("account settings", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  async function account(username: string) {
    const user = await db
      .insertInto("users")
      .values({
        username,
        email: `${username}@charlotte.edu`,
        password_hash: await hashPassword(PASSWORD),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const { token } = await createSession(db, user.id);
    return { user, cookie: `${SESSION_COOKIE}=${token}` };
  }
  const newCookie = (res: Response) =>
    res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(";")[0];

  const form = (cookie: string, path: string, fields: Record<string, string>) =>
    fetch(base + path, {
      method: "POST",
      redirect: "manual",
      headers: { cookie, accept: "text/html" },
      body: new URLSearchParams(fields),
    });
  const login = (login: string, password: string) =>
    fetch(`${base}/login`, {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({ login, password }),
    });
  const sessionCount = async (userId: number) =>
    (await db.selectFrom("sessions").select("token_hash").where("user_id", "=", userId).execute()).length;

  try {
    await t.test("the page needs a log-in and never shows the password hash", async () => {
      const anon = await fetch(`${base}/account`, { redirect: "manual" });
      assert.equal(anon.status, 302);
      assert.equal(anon.headers.get("location"), "/login?next=%2Faccount");

      const me = await account("acct_viewer");
      const res = await fetch(`${base}/account`, { headers: { cookie: me.cookie } });
      assert.equal(res.status, 200);
      assert.match(res.headers.get("cache-control")!, /no-store/);
      const html = await res.text();
      assert.match(html, /acct_viewer@charlotte\.edu/);
      assert.doesNotMatch(html, /scrypt\$/);
      assert.match(html, /You’re only signed in here|You&#x27;re only signed in here|You're only signed in here/);
    });

    await t.test("changing the password checks the old one and signs out other devices", async () => {
      const me = await account("acct_changer");
      const other = await createSession(db, me.user.id);
      assert.equal(await sessionCount(me.user.id), 2);

      const wrong = await form(me.cookie, "/account/password", {
        current_password: "not it at all",
        new_password: "a brand new password",
        confirm_password: "a brand new password",
      });
      assert.equal(wrong.status, 400);
      assert.match(await wrong.text(), /isn(?:&#x27;|')t your current password/);

      const mismatch = await form(me.cookie, "/account/password", {
        current_password: PASSWORD,
        new_password: "a brand new password",
        confirm_password: "something else",
      });
      assert.equal(mismatch.status, 400);
      const short = await form(me.cookie, "/account/password", {
        current_password: PASSWORD,
        new_password: "short",
        confirm_password: "short",
      });
      assert.equal(short.status, 400);

      const ok = await form(me.cookie, "/account/password", {
        current_password: PASSWORD,
        new_password: "a brand new password",
        confirm_password: "a brand new password",
      });
      assert.equal(ok.status, 303);
      assert.equal(ok.headers.get("location"), "/account?saved=password");
      const fresh = newCookie(ok);
      assert.ok(fresh && fresh !== me.cookie);
      assert.equal(await sessionCount(me.user.id), 1);

      // The old cookie and the other device are both signed out.
      for (const cookie of [me.cookie, `${SESSION_COOKIE}=${other.token}`]) {
        const res = await fetch(`${base}/account`, { redirect: "manual", headers: { cookie } });
        assert.equal(res.status, 302);
      }
      const page = await fetch(`${base}/account?saved=password`, { headers: { cookie: fresh! } });
      assert.match(await page.text(), /Password changed/);

      assert.equal((await login("acct_changer", PASSWORD)).status, 401);
      assert.equal((await login("acct_changer", "a brand new password")).status, 303);
    });

    await t.test("sign out everywhere else keeps this session", async () => {
      const me = await account("acct_revoker");
      await createSession(db, me.user.id);
      await createSession(db, me.user.id);
      const before = await fetch(`${base}/account`, { headers: { cookie: me.cookie } });
      assert.match(await before.text(), /signed in on 2 other devices/);
      const res = await form(me.cookie, "/account/sessions/revoke", {});
      assert.equal(res.status, 303);
      assert.equal(await sessionCount(me.user.id), 1);
      const after = await fetch(`${base}/account?saved=sessions`, { headers: { cookie: me.cookie } });
      assert.equal(after.status, 200);
      assert.match(await after.text(), /Signed out of every other device/);
    });

    await t.test("deleting the account needs the username and password, then removes everything", async () => {
      const me = await account("acct_leaver");
      const friend = await account("acct_friend");
      const profile = await db
        .insertInto("profiles")
        .values({ user_id: me.user.id, age: 20, class: "Junior", gender: "Other", major: "Computer Science" })
        .returning("id")
        .executeTakeFirstOrThrow();
      const friendProfile = await db
        .insertInto("profiles")
        .values({ user_id: friend.user.id, age: 21, class: "Senior", gender: "Other", major: "Computer Science" })
        .returning("id")
        .executeTakeFirstOrThrow();
      const thread = await db
        .insertInto("threads")
        .values({ profile_id: profile.id, category: "general", title: "Bye", body: "Leaving soon" })
        .returning("id")
        .executeTakeFirstOrThrow();
      await db.insertInto("friend_request").values({ sender_id: profile.id, receiver_id: friendProfile.id }).execute();

      const noConfirm = await form(me.cookie, "/account/delete", { confirm: "someone", password: PASSWORD });
      assert.equal(noConfirm.status, 400);
      assert.match(await noConfirm.text(), /Type your username, acct_leaver/);
      const badPassword = await form(me.cookie, "/account/delete", { confirm: "ACCT_LEAVER", password: "nope nope" });
      assert.equal(badPassword.status, 400);
      assert.ok(await db.selectFrom("users").select("id").where("id", "=", me.user.id).executeTakeFirst());

      const res = await form(me.cookie, "/account/delete", { confirm: "ACCT_LEAVER", password: PASSWORD });
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), "/login?account_deleted");
      assert.match(res.headers.get("set-cookie")!, new RegExp(`${SESSION_COOKIE}=;`));
      for (const [table, column, value] of [
        ["users", "id", me.user.id],
        ["sessions", "user_id", me.user.id],
        ["profiles", "user_id", me.user.id],
        ["threads", "id", thread.id],
        ["friend_request", "sender_id", profile.id],
      ] as const) {
        const rows = await db.selectFrom(table).selectAll().where(column as never, "=", value as never).execute();
        assert.equal(rows.length, 0, table);
      }
      assert.ok(await db.selectFrom("users").select("id").where("id", "=", friend.user.id).executeTakeFirst());
      const notice = await fetch(`${base}/login?account_deleted`);
      assert.match(await notice.text(), /Your account was deleted/);
      assert.equal((await login("acct_leaver", PASSWORD)).status, 401);
    });

    await t.test("password checks are rate limited per account", async () => {
      const me = await account("acct_guesser");
      let status = 0;
      for (let i = 0; i < 11; i++) {
        const res = await form(me.cookie, "/account/delete", { confirm: "acct_guesser", password: `guess ${i}` });
        status = res.status;
      }
      assert.equal(status, 429);
    });

    await t.test("expired sessions are cleaned up", async () => {
      const me = await account("acct_expired");
      await db
        .insertInto("sessions")
        .values({ token_hash: "old", user_id: me.user.id, expires_at: new Date(Date.now() - 1000) })
        .execute();
      assert.ok((await deleteExpiredSessions(db)) >= 1);
      assert.equal(await sessionCount(me.user.id), 1);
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
