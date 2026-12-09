import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { PHOTO_URL } from "../src/features/profile/photo.js";
import { createSession, SESSION_COOKIE } from "../src/features/auth/sessions.js";
import { createTestDatabase } from "./helpers/db.js";

test("pausing and deleting a profile", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  // Each student can be found on Discover and both finders until they pause.
  async function student(username: string) {
    const user = await db
      .insertInto("users")
      .values({
        username,
        email: `${username}@charlotte.edu`,
        password_hash: "unused-in-this-test",
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const profile = await db
      .insertInto("profiles")
      .values({
        user_id: user.id,
        age: 22,
        class: "Junior",
        gender: "Man",
        major: "Pause Studies",
        bio: `${username}-bio`,
        visibility: "campus",
        profile_picture: PHOTO_URL,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await db
      .insertInto("profile_photos")
      .values({ profile_id: profile.id, image: Buffer.from(username) })
      .execute();
    await db
      .insertInto("study_finder")
      .values({ user_id: user.id, subject: "Databases", course: "ITSC 3160" })
      .execute();
    await db
      .insertInto("gaming_finder")
      .values({ user_id: user.id, games: "Tetris", platforms: "PC" })
      .execute();
    await db
      .insertInto("companion_types")
      .values([
        { user_id: user.id, type: "study" },
        { user_id: user.id, type: "gaming" },
      ])
      .execute();
    const { token } = await createSession(db, user.id);
    return { user, profile, cookie: `${SESSION_COOKIE}=${token}` };
  }

  const viewer = await student("pd_viewer");
  const pauser = await student("pd_pauser");
  const leaver = await student("pd_leaver");
  await db
    .insertInto("friends")
    .values({
      profile_a_id: Math.min(viewer.profile.id, pauser.profile.id),
      profile_b_id: Math.max(viewer.profile.id, pauser.profile.id),
    })
    .execute();

  function call(
    path: string,
    cookie: string,
    init: { method?: string; form?: Record<string, string>; html?: boolean } = {},
  ) {
    return fetch(base + path, {
      method: init.method ?? (init.form ? "POST" : "GET"),
      redirect: "manual",
      headers: { cookie, accept: init.html || init.form ? "text/html" : "application/json" },
      body: init.form ? new URLSearchParams(init.form) : undefined,
    });
  }
  async function names(path: string, key: string, cookie = viewer.cookie) {
    const response = await call(path, cookie);
    assert.equal(response.status, 200, path);
    const body = await response.json();
    return body[key].map((person: { username: string }) => person.username);
  }
  const where = [
    ["/discover", "people"],
    ["/finder/study", "results"],
    ["/finder/gaming", "results"],
  ] as const;

  try {
    await t.test("pausing and resuming need a login and a profile", async () => {
      for (const path of ["/profile/pause", "/profile/resume", "/profile/delete"]) {
        assert.equal((await call(path, "", { form: {} })).status, 401, path);
      }
      const newcomer = await db
        .insertInto("users")
        .values({ username: "pd_newcomer", email: "pd_newcomer@charlotte.edu", password_hash: "x" })
        .returningAll()
        .executeTakeFirstOrThrow();
      const { token } = await createSession(db, newcomer.id);
      const cookie = `${SESSION_COOKIE}=${token}`;
      assert.equal((await call("/profile/pause", cookie, { method: "POST" })).status, 404);
      assert.equal((await call("/profile/delete", cookie, { form: { confirm: "pd_newcomer" } })).status, 404);
    });

    await t.test("a paused student disappears everywhere but keeps every setting", async () => {
      for (const [path, key] of where) assert.ok((await names(path, key)).includes("pd_pauser"), path);

      const paused = await call("/profile/pause", pauser.cookie, { form: {} });
      assert.equal(paused.status, 303);
      assert.equal(paused.headers.get("location"), "/profile?saved=paused");

      for (const [path, key] of where)
        assert.ok(!(await names(path, key)).includes("pd_pauser"), path);
      assert.equal((await call("/users/pd_pauser", viewer.cookie)).status, 404);
      assert.equal((await call("/users/pd_pauser/photo", viewer.cookie)).status, 404);
      assert.equal((await call(`/discover/${pauser.profile.id}/photo`, viewer.cookie)).status, 404);
      assert.equal((await call(`/finder/study/${pauser.user.id}/photo`, viewer.cookie)).status, 404);
      const friendFinder = await (await call("/finder/friends", viewer.cookie, { html: true })).text();
      assert.doesNotMatch(friendFinder, /pd_pauser/);

      const own = await (await call("/profile", pauser.cookie)).json();
      assert.equal(own.paused, true);
      assert.equal(own.visibility, "campus");
      assert.equal(own.bio, "pd_pauser-bio");
      const ownDiscover = await (await call("/discover", pauser.cookie)).json();
      assert.equal(ownDiscover.hiddenFromOthers, "paused");
      const page = await (await call("/profile?saved=paused", pauser.cookie, { html: true })).text();
      assert.match(page, /Profile paused/);
      assert.match(page, /action="\/profile\/resume"/);
      const finder = await (await call("/finder/gaming", pauser.cookie, { html: true })).text();
      assert.match(finder, /Your profile is paused/);
    });

    await t.test("friends of a paused student see only their username", async () => {
      const { friends } = await (await call("/friends", viewer.cookie)).json();
      assert.equal(friends.length, 1);
      assert.equal(friends[0].username, "pd_pauser");
      assert.equal(friends[0].profileOpen, false);
      assert.equal("bio" in friends[0], false);
      assert.equal(friends[0].profilePicture, null);
    });

    await t.test("nobody can send a paused student a new friend request", async () => {
      const response = await call(`/friends/requests/${pauser.profile.id}`, leaver.cookie, { method: "POST" });
      assert.equal(response.status, 409);
      assert.match((await response.json()).error, /paused/);
      assert.equal((await db.selectFrom("friend_request").selectAll().execute()).length, 0);
    });

    await t.test("resuming brings the student back exactly as they were", async () => {
      const resumed = await call("/profile/resume", pauser.cookie, { method: "POST" });
      assert.equal(resumed.status, 200);
      assert.deepEqual(await resumed.json(), { paused: false });
      for (const [path, key] of where) assert.ok((await names(path, key)).includes("pd_pauser"), path);
      const seen = await (await call("/users/pd_pauser", viewer.cookie)).json();
      assert.equal(seen.bio, "pd_pauser-bio");
      assert.equal((await call(`/friends/requests/${pauser.profile.id}`, leaver.cookie, { method: "POST" })).status, 201);
    });

    await t.test("the profile page offers delete with a confirmation", async () => {
      const page = await (await call("/profile", leaver.cookie, { html: true })).text();
      assert.match(page, /action="\/profile\/delete"/);
      assert.match(page, /name="confirm"/);
      assert.match(page, /Type your username, <strong>pd_leaver<\/strong>/);
    });

    await t.test("deleting needs the student's own username typed in", async () => {
      for (const confirm of ["", "pd_viewer", "delete"]) {
        const response = await call("/profile/delete", leaver.cookie, { form: { confirm } });
        assert.equal(response.status, 400, confirm);
        assert.match(await response.text(), /Type your username, pd_leaver, to delete your profile/);
      }
      assert.ok(await db.selectFrom("profiles").select("id").where("id", "=", leaver.profile.id).executeTakeFirst());
    });

    await t.test("deleting removes the profile and everything attached to it", async () => {
      const response = await call("/profile/delete", leaver.cookie, { form: { confirm: " PD_Leaver " } });
      assert.equal(response.status, 303);
      assert.equal(response.headers.get("location"), "/profile?deleted=1");

      const userId = leaver.user.id;
      const profileId = leaver.profile.id;
      assert.equal((await db.selectFrom("profiles").selectAll().where("user_id", "=", userId).execute()).length, 0);
      assert.equal((await db.selectFrom("profile_photos").selectAll().where("profile_id", "=", profileId).execute()).length, 0);
      assert.equal((await db.selectFrom("study_finder").selectAll().where("user_id", "=", userId).execute()).length, 0);
      assert.equal((await db.selectFrom("gaming_finder").selectAll().where("user_id", "=", userId).execute()).length, 0);
      assert.equal((await db.selectFrom("companion_types").selectAll().where("user_id", "=", userId).execute()).length, 0);
      assert.equal((await db.selectFrom("friend_request").selectAll().where("sender_id", "=", profileId).execute()).length, 0);
      assert.ok(await db.selectFrom("users").select("id").where("id", "=", userId).executeTakeFirst());

      for (const [path, key] of where) assert.ok(!(await names(path, key)).includes("pd_leaver"), path);
      const after = await (await call("/profile?deleted=1", leaver.cookie, { html: true })).text();
      assert.match(after, /Your profile was deleted/);
      assert.equal((await call("/profile", leaver.cookie)).status, 404);
    });

    await t.test("cross-site forms cannot pause or delete a profile", async () => {
      for (const path of ["/profile/pause", "/profile/delete"]) {
        const response = await fetch(base + path, {
          method: "POST",
          redirect: "manual",
          headers: { cookie: viewer.cookie, accept: "text/html", "sec-fetch-site": "cross-site" },
          body: new URLSearchParams({ confirm: "pd_viewer" }),
        });
        assert.equal(response.status, 403, path);
      }
      const own = await (await call("/profile", viewer.cookie)).json();
      assert.equal(own.paused, false);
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
