import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { createSession, SESSION_COOKIE } from "../src/features/auth/sessions.js";
import { createTestDatabase } from "./helpers/db.js";

test("dating finder", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  /** A student with a main profile and, unless `prefs` is false, dating preferences. */
  async function student(
    username: string,
    {
      age = 21,
      gender = "Man",
      interested_in = "Women",
      age_min = 18,
      age_max = 30,
      looking_for = "Long-term relationship",
      prefs = true,
      datingOn = true,
      visibility = "campus" as "campus" | "friends" | "private",
    } = {},
  ) {
    const user = await db
      .insertInto("users")
      .values({
        username,
        email: `${username}@charlotte.edu`,
        password_hash: "unused-in-this-test",
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await db
      .insertInto("profiles")
      .values({
        user_id: user.id,
        age,
        class: "Junior",
        gender,
        major: "Computer Science",
        visibility,
      })
      .execute();
    if (prefs) {
      await db
        .insertInto("dating_preferences")
        .values({ user_id: user.id, interested_in, age_min, age_max, looking_for })
        .execute();
      if (datingOn)
        await db
          .insertInto("companion_types")
          .values({ user_id: user.id, type: "dating" })
          .execute();
    }
    const { token } = await createSession(db, user.id);
    return { id: user.id, cookie: `${SESSION_COOKIE}=${token}` };
  }

  const alex = await student("date_alex", {
    gender: "Woman",
    interested_in: "Men",
    age_min: 19,
    age_max: 25,
  });
  // Fit alex, and alex fits them
  const ben = await student("date_ben", { age: 22, interested_in: "Women, Non-binary people" });
  const carl = await student("date_carl", {
    age: 23,
    interested_in: "Everyone",
    age_min: 20,
    looking_for: "Something casual",
  });
  // Each misses by one rule
  const dan = await student("date_dan", { interested_in: "Men" }); // doesn't want women
  await student("date_eve", { gender: "Woman", interested_in: "Everyone" }); // alex wants men
  await student("date_finn", { age: 30 }); // older than alex's range
  await student("date_gus", { age: 20, age_max: 20 }); // alex is older than his range
  await student("date_hal", { visibility: "private" });
  await student("date_ivan", { datingOn: false });
  const teen = await student("date_teen", { age: 17, prefs: false });
  const noPrefs = await student("date_noprefs", { prefs: false });

  function get(path: string, cookie: string, json = true) {
    return fetch(base + path, {
      redirect: "manual",
      headers: { cookie, accept: json ? "application/json" : "text/html" },
    });
  }
  function post(path: string, cookie: string, json = true) {
    return fetch(base + path, {
      method: "POST",
      redirect: "manual",
      headers: { cookie, accept: json ? "application/json" : "text/html" },
    });
  }
  function sendMessage(cookie: string, username: string, body: string) {
    return fetch(`${base}/messages/${username}`, {
      method: "POST",
      redirect: "manual",
      headers: { cookie, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ body }),
    });
  }
  async function finder(cookie: string) {
    const res = await get("/finder/dating", cookie);
    assert.equal(res.status, 200);
    return res.json();
  }
  const names = (people: { username: string }[]) => people.map((p) => p.username);

  try {
    await t.test("login is required", async () => {
      const page = await get("/finder/dating", "", false);
      assert.equal(page.status, 302);
      assert.equal(page.headers.get("location"), `/login?next=${encodeURIComponent("/finder/dating")}`);
      assert.equal((await get("/finder/dating", "")).status, 401);
      assert.equal((await post(`/finder/dating/${ben.id}/like`, "")).status, 401);
    });

    await t.test("only shows students who fit both ways, same goal first", async () => {
      const body = await finder(alex.cookie);
      assert.equal(body.status, "ready");
      assert.deepEqual(names(body.candidates), ["date_ben", "date_carl"]);
      assert.equal(body.candidates[0].lookingFor, "Long-term relationship");
      assert.deepEqual(body.matches, []);
      const text = JSON.stringify(body);
      assert.ok(!text.includes("@charlotte.edu"));
      assert.ok(!text.includes("interested_in"));
    });

    await t.test("students under 18 and students without preferences can't use it", async () => {
      assert.equal((await get("/finder/dating", teen.cookie)).status, 403);
      const teenPage = await get("/finder/dating", teen.cookie, false);
      assert.equal(teenPage.status, 403);
      assert.match(await teenPage.text(), /only open to students 18 and older/);
      assert.equal((await post(`/finder/dating/${ben.id}/like`, teen.cookie)).status, 403);

      const setup = await finder(noPrefs.cookie);
      assert.equal(setup.status, "needs_setup");
      assert.deepEqual(setup.candidates, []);
      assert.match(await (await get("/finder/dating", noPrefs.cookie, false)).text(), /Set up dating/);
      assert.equal((await post(`/finder/dating/${alex.id}/like`, noPrefs.cookie)).status, 409);
    });

    await t.test("can only like students the finder would show", async () => {
      assert.equal((await post(`/finder/dating/${dan.id}/like`, alex.cookie)).status, 404);
      assert.equal((await post(`/finder/dating/${alex.id}/like`, alex.cookie)).status, 404);
      assert.equal((await post(`/finder/dating/${noPrefs.id}/pass`, alex.cookie)).status, 404);
      for (const id of ["abc", "0", "99999999999"])
        assert.equal((await post(`/finder/dating/${id}/like`, alex.cookie)).status, 404, id);
    });

    await t.test("a like stays secret until it's mutual", async () => {
      const res = await post(`/finder/dating/${alex.id}/like`, ben.cookie);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { matched: false });
      const body = await finder(alex.cookie);
      assert.deepEqual(names(body.candidates), ["date_ben", "date_carl"]);
      assert.deepEqual(body.matches, []);
      // Ben doesn't see alex again after deciding
      assert.ok(!names((await finder(ben.cookie)).candidates).includes("date_alex"));
    });

    await t.test("passing hides the student for both of them", async () => {
      const res = await post(`/finder/dating/${carl.id}/pass`, alex.cookie, false);
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), "/finder/dating");
      assert.deepEqual(names((await finder(alex.cookie)).candidates), ["date_ben"]);
      assert.ok(!names((await finder(carl.cookie)).candidates).includes("date_alex"));
    });

    await t.test("two likes make a match", async () => {
      const res = await post(`/finder/dating/${ben.id}/like`, alex.cookie, false);
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), `/finder/dating?matched=${ben.id}`);

      const html = await (await get(`/finder/dating?matched=${ben.id}`, alex.cookie, false)).text();
      assert.match(html, /It’s a match!/);
      assert.match(html, /Your matches/);
      assert.match(html, /date_ben/);
      // ?matched= only shows a banner for a real match
      const fake = await (await get(`/finder/dating?matched=${carl.id}`, alex.cookie, false)).text();
      assert.doesNotMatch(fake, /It’s a match!/);

      const body = await finder(alex.cookie);
      assert.deepEqual(body.candidates, []);
      assert.deepEqual(names(body.matches), ["date_ben"]);
      assert.deepEqual(names((await finder(ben.cookie)).matches), ["date_alex"]);
    });

    await t.test("matches can message each other", async () => {
      const html = await (await get(`/finder/dating?matched=${ben.id}`, alex.cookie, false)).text();
      assert.match(html, /href="\/messages\/date_ben"/);

      const inbox = await (await get("/messages", alex.cookie)).json();
      assert.deepEqual(names(inbox.matches), ["date_ben"]);
      assert.deepEqual(inbox.friends, []);
      assert.match(await (await get("/messages", alex.cookie, false)).text(), /Your dating matches/);

      assert.equal((await sendMessage(alex.cookie, "date_ben", "hi ben")).status, 201);
      const convo = await (await get("/messages/date_alex", ben.cookie)).json();
      assert.equal(convo.canSend, true);
      assert.equal((await sendMessage(ben.cookie, "date_alex", "hey!")).status, 201);
      // Once they've talked, alex shows up as a conversation instead
      assert.deepEqual((await (await get("/messages", alex.cookie)).json()).matches, []);

      // Carl was passed on, so he's not a match
      const blocked = await sendMessage(carl.cookie, "date_alex", "hello?");
      assert.equal(blocked.status, 403);
      assert.deepEqual(await blocked.json(), { error: "You can only message friends and dating matches." });
    });

    await t.test("passing on a match unmatches", async () => {
      assert.equal((await post(`/finder/dating/${alex.id}/pass`, ben.cookie)).status, 200);
      assert.deepEqual((await finder(alex.cookie)).matches, []);
      assert.deepEqual((await finder(ben.cookie)).matches, []);
      // The conversation stays, but neither can send anymore
      const convo = await (await get("/messages/date_ben", alex.cookie)).json();
      assert.equal(convo.canSend, false);
      assert.equal((await sendMessage(alex.cookie, "date_ben", "wait")).status, 403);
    });

    await t.test("removing dating preferences erases likes and matches", async () => {
      await post(`/finder/dating/${alex.id}/like`, ben.cookie);
      assert.deepEqual(names((await finder(alex.cookie)).matches), ["date_ben"]);
      const res = await fetch(`${base}/profile/dating`, {
        method: "DELETE",
        headers: { accept: "application/json", cookie: ben.cookie },
      });
      assert.equal(res.status, 200);
      const left = await db
        .selectFrom("dating_likes")
        .selectAll()
        .where((eb) => eb.or([eb("from_user_id", "=", ben.id), eb("to_user_id", "=", ben.id)]))
        .execute();
      assert.deepEqual(left, []);
      assert.deepEqual((await finder(alex.cookie)).matches, []);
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
