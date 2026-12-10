import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { createSession, SESSION_COOKIE } from "../src/features/auth/sessions.js";
import { createTestDatabase } from "./helpers/db.js";

test("theme setting on the profile page", async () => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  try {
    // No profile needed: the theme belongs to the account.
    const user = await db
      .insertInto("users")
      .values({ username: "theme_student", email: "theme_student@charlotte.edu", password_hash: "unused" })
      .returningAll()
      .executeTakeFirstOrThrow();
    assert.equal(user.theme, "system");
    const { token } = await createSession(db, user.id);
    const cookie = `${SESSION_COOKIE}=${token}`;

    const html = async (path: string, withCookie = true) => {
      const res = await fetch(base + path, { headers: { accept: "text/html", ...(withCookie ? { cookie } : {}) } });
      return res.text();
    };
    const save = (theme: string, accept = "text/html") =>
      fetch(base + "/profile/theme", {
        method: "POST",
        redirect: "manual",
        headers: { cookie, accept, "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ theme }),
      });

    // Default: follow the device
    let page = await html("/profile");
    assert.match(page, /<html lang="en" data-theme="system">/);
    assert.match(page, /<meta name="color-scheme" content="light dark"\/>/);
    assert.match(page, /action="\/profile\/theme"/);
    assert.match(page, /checked="" value="system"/);

    // Pick Dark: saved, applied on every page, and the form shows it
    let res = await save("dark");
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "/profile?saved=theme");
    const saved = await db.selectFrom("users").select("theme").where("id", "=", user.id).executeTakeFirstOrThrow();
    assert.equal(saved.theme, "dark");
    page = await html("/profile?saved=theme");
    assert.match(page, /data-theme="dark"/);
    assert.match(page, /<meta name="color-scheme" content="dark"\/>/);
    assert.match(page, /Theme saved\./);
    assert.match(page, /checked="" value="dark"/);
    assert.match(await html("/threads"), /data-theme="dark"/);

    // Pick Light, over JSON
    res = await save("light", "application/json");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { theme: "light" });
    assert.match(await html("/threads"), /data-theme="light"/);

    // Anything else is rejected and nothing changes
    res = await save("purple");
    assert.equal(res.status, 400);
    assert.match(await html("/threads"), /data-theme="light"/);

    // Logged out: device setting, and saving needs a log-in
    assert.match(await html("/login", false), /data-theme="system"/);
    const anonymous = await fetch(base + "/profile/theme", {
      method: "POST",
      redirect: "manual",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ theme: "dark" }),
    });
    assert.equal(anonymous.status, 401);

    // The database only accepts the three themes
    await assert.rejects(
      db.updateTable("users").set({ theme: "purple" as never }).where("id", "=", user.id).execute(),
      { code: "23514" },
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const rollback = await migrator.migrateTo(NO_MIGRATIONS);
    await db.destroy();
    if (rollback.error) throw rollback.error;
  }
});
