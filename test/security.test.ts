import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { hashPassword } from "../src/features/auth/passwords.js";
import { RateLimiter } from "../lib/rate-limit.js";
import { securityHeaders } from "../middleware/security.js";
import { createTestDatabase } from "./helpers/db.js";

async function listen(app: express.Express) {
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  return { server, base: `http://localhost:${(server.address() as AddressInfo).port}` };
}
const close = (server: Server) =>
  new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));

test("security headers, request bodies, and public pages", async (t) => {
  const { server, base } = await listen(createApp());
  try {
    await t.test("every response carries security headers and no X-Powered-By", async () => {
      for (const path of ["/", "/login", "/does-not-exist", "/css/styles.css", "/health"]) {
        const res = await fetch(base + path);
        assert.equal(res.headers.get("x-powered-by"), null, path);
        assert.equal(res.headers.get("x-content-type-options"), "nosniff", path);
        assert.equal(res.headers.get("x-frame-options"), "DENY", path);
        assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin", path);
        const csp = res.headers.get("content-security-policy")!;
        assert.match(csp, /default-src 'self'/, path);
        assert.match(csp, /frame-ancestors 'none'/, path);
        assert.match(csp, /object-src 'none'/, path);
      }
    });

    await t.test("malformed or oversized bodies are client errors, not crashes", async () => {
      const bad = await fetch(`${base}/login`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: "{not json",
      });
      assert.equal(bad.status, 400);
      assert.deepEqual(await bad.json(), { error: "The request body isn't valid JSON." });

      const huge = await fetch(`${base}/login`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: `login=${"x".repeat(200_000)}`,
      });
      assert.equal(huge.status, 413);
    });

    await t.test("policy pages are public and linked from sign-up", async () => {
      for (const [path, heading] of [
        ["/guidelines", "Community Guidelines"],
        ["/privacy", "Privacy Policy"],
        ["/terms", "Terms of Service"],
      ]) {
        const res = await fetch(base + path);
        assert.equal(res.status, 200, path);
        assert.match(await res.text(), new RegExp(`<h1>${heading}</h1>`), path);
      }
      const signup = await (await fetch(`${base}/signup`)).text();
      for (const path of ["/guidelines", "/terms", "/privacy"])
        assert.match(signup, new RegExp(`href="${path}"`));
    });

    await t.test("robots.txt keeps signed-in pages out of search engines", async () => {
      const res = await fetch(`${base}/robots.txt`);
      assert.equal(res.status, 200);
      const text = await res.text();
      assert.match(text, /Disallow: \//);
      assert.match(text, /Allow: \/signup/);
    });

    await t.test("static files outside dist/assets aren't cached forever", async () => {
      const res = await fetch(`${base}/assets/finder/pass.svg`);
      assert.equal(res.status, 200);
      assert.doesNotMatch(res.headers.get("cache-control") ?? "", /immutable/);
    });
  } finally {
    await close(server);
  }
});

test("production security headers", async () => {
  const app = express();
  app.use(securityHeaders({ production: true }));
  app.get("/", (_req, res) => res.send("ok"));
  const { server, base } = await listen(app);
  try {
    const res = await fetch(base);
    const csp = res.headers.get("content-security-policy")!;
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.doesNotMatch(csp, /unsafe-eval/);
    assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
    assert.match(csp, /upgrade-insecure-requests/);
    assert.match(res.headers.get("strict-transport-security")!, /max-age=31536000/);
  } finally {
    await close(server);
  }
});

test("rate limiter windows", () => {
  let now = 0;
  const limiter = new RateLimiter(() => now);
  const rule = { max: 2, windowMs: 1000 };
  assert.equal(limiter.hit("a", rule), 0);
  assert.equal(limiter.hit("a", rule), 0);
  assert.equal(limiter.retryAfter("a", rule), 1);
  assert.equal(limiter.hit("a", rule), 1);
  assert.equal(limiter.hit("b", rule), 0, "other keys are separate");
  now = 1000;
  assert.equal(limiter.retryAfter("a", rule), 0, "the window resets");
  assert.equal(limiter.hit("a", rule), 0);
  limiter.reset("a");
  assert.equal(limiter.retryAfter("a", rule), 0);
});

test("log-in is limited per account after repeated wrong passwords", async () => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const { server, base } = await listen(createApp({ db }));
  const login = (login: string, password: string) =>
    fetch(`${base}/login`, {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({ login, password }),
    });
  try {
    await db
      .insertInto("users")
      .values([
        { username: "limited", email: "limited@charlotte.edu", password_hash: await hashPassword("right password") },
        { username: "other", email: "other@charlotte.edu", password_hash: await hashPassword("right password") },
      ])
      .execute();

    // A successful log-in clears earlier mistakes.
    for (let i = 0; i < 9; i++) assert.equal((await login("limited", "wrong")).status, 401);
    assert.equal((await login("LIMITED", "right password")).status, 303);

    for (let i = 0; i < 10; i++) assert.equal((await login("limited", `wrong ${i}`)).status, 401);
    const blocked = await login("limited", "right password");
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
    assert.match(await blocked.text(), /Too many wrong passwords for this account/);
    // Other accounts on the same network still work.
    assert.equal((await login("other", "right password")).status, 303);
  } finally {
    await close(server);
    const rollback = await migrator.migrateTo(NO_MIGRATIONS);
    await db.destroy();
    if (rollback.error) throw rollback.error;
  }
});
