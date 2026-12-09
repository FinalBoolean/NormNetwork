import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { sql } from "kysely";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { PHOTO_URL } from "../src/features/profile/photo.js";
import { createSession, SESSION_COOKIE } from "../src/features/auth/sessions.js";
import { createTestDatabase } from "./helpers/db.js";

test("profile privacy rules", async (t) => {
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
        password_hash: "unused-in-this-test",
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const { token } = await createSession(db, user.id);
    return { user, cookie: `${SESSION_COOKIE}=${token}` };
  }

  const alice = await account("privacy_alice");
  const bob = await account("privacy_bob");
  const cara = await account("privacy_cara");
  const profile = {
    age: 47,
    class: "Junior",
    gender: "Non-binary",
    major: "Computer Science",
    bio: "secret-bio-token",
  };

  function call(
    path: string,
    cookie = "",
    init: RequestInit & { json?: boolean } = {},
  ) {
    const headers = new Headers(init.headers);
    if (cookie) headers.set("cookie", cookie);
    if (init.json) headers.set("accept", "application/json");
    return fetch(base + path, { redirect: "manual", ...init, headers });
  }

  async function save(body: unknown, cookie = alice.cookie, method = "PATCH") {
    return call("/profile", cookie, {
      method,
      json: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  function finderCard(html: string) {
  const start = html.indexOf('class="finder-main"');
  assert.ok(start >= 0);
  return html.slice(start, html.indexOf('class="app-bottomnav"', start));
}

  function pageData(html: string) {
    const serialized = html.match(
      /<script id="page-data" type="application\/json">(.*?)<\/script>/s,
    )?.[1];
    assert.ok(serialized);
    return JSON.parse(serialized);
  }

  try {
    await t.test("viewing someone else requires a login", async () => {
      const res = await call(`/users/${alice.user.username}`);
      assert.equal(res.status, 302);
      assert.equal(
        res.headers.get("location"),
        `/login?next=${encodeURIComponent(`/users/${alice.user.username}`)}`,
      );
    });

    await t.test("new profiles stay private until the owner opens them", async () => {
      const created = await save(profile, alice.cookie, "POST");
      assert.equal(created.status, 201);
      const saved = await created.json();
      assert.equal(saved.visibility, "private");
      assert.equal(saved.show_age, true);
      assert.equal(saved.show_gender, true);
      assert.equal(saved.show_bio, true);
      assert.equal(saved.age, 47);
      const hidden = await call(`/users/${alice.user.username}`, bob.cookie, {
        json: true,
      });
      assert.equal(hidden.status, 404);
      assert.equal((await save({ visibility: "campus" })).status, 200);
      const seen = await (await call(`/users/${alice.user.username}`, bob.cookie, { json: true })).json();
      assert.equal(seen.age, 47);
      assert.equal(seen.gender, "Non-binary");
      assert.equal(seen.bio, "secret-bio-token");
      assert.equal(seen.major, "Computer Science");
      assert.equal(seen.friendsOnly, false);
      assert.deepEqual(seen.hidden, []);
      assert.equal(seen.email, undefined);
      assert.equal(seen.user_id, undefined);
      assert.ok(!JSON.stringify(seen).includes(alice.user.email));
    });

    await t.test("hidden details stay on the owner's profile only", async () => {
      assert.equal((await save({ show_age: false })).status, 200);
      const owner = await (await call("/profile", alice.cookie, { json: true })).json();
      assert.equal(owner.age, 47);
      assert.equal(owner.show_age, false);
      const seen = await (await call(`/users/${alice.user.username}`, bob.cookie, { json: true })).json();
      assert.equal("age" in seen, false);
      assert.equal(seen.gender, "Non-binary");
      assert.deepEqual(seen.hidden, ["age"]);
      const html = await (await call(`/users/${alice.user.username}`, bob.cookie)).text();
      assert.equal(pageData(html).person.age, undefined);
      assert.match(html, /Not shared:[\s\S]*age/);
    });

    await t.test("friends-only profiles withhold personal details", async () => {
      assert.equal(
        (await save({ visibility: "friends", show_age: true })).status,
        200,
      );
      const stranger = await (
        await call(`/users/${alice.user.username}`, bob.cookie, { json: true })
      ).json();
      assert.equal(stranger.friendsOnly, true);
      assert.equal(stranger.major, "Computer Science");
      assert.equal(stranger.class, "Junior");
      assert.deepEqual(stranger.hidden, ["age", "gender", "bio"]);
      assert.equal("bio" in stranger, false);
      const html = await (await call(`/users/${alice.user.username}`, bob.cookie)).text();
      assert.match(html, /visible to friends/);
      assert.doesNotMatch(html, /secret-bio-token/);
      assert.doesNotMatch(html, /Non-binary/);
    });

    await t.test("accepted friends see details the owner still shares", async () => {
      assert.equal((await save(profile, bob.cookie, "POST")).status, 201);
      const ids = await db
        .selectFrom("profiles")
        .select(["id", "user_id"])
        .where("user_id", "in", [alice.user.id, bob.user.id])
        .execute();
      const aliceId = ids.find((row) => row.user_id === alice.user.id)!.id;
      const bobId = ids.find((row) => row.user_id === bob.user.id)!.id;
      await db
        .insertInto("friends")
        .values({
          profile_a_id: Math.min(aliceId, bobId),
          profile_b_id: Math.max(aliceId, bobId),
        })
        .execute();
      const seen = await (
        await call(`/users/${alice.user.username}`, bob.cookie, { json: true })
      ).json();
      assert.equal(seen.friendsOnly, false);
      assert.equal(seen.age, 47);
      assert.equal(seen.bio, "secret-bio-token");
      assert.equal((await save({ show_gender: false })).status, 200);
      const hiddenGender = await (
        await call(`/users/${alice.user.username}`, bob.cookie, { json: true })
      ).json();
      assert.equal("gender" in hiddenGender, false);
      assert.equal(hiddenGender.age, 47);
      assert.deepEqual(hiddenGender.hidden, ["gender"]);
    });

    await t.test("private profiles and their photos are invisible to others", async () => {
      const aliceProfile = await db
        .selectFrom("profiles")
        .select("id")
        .where("user_id", "=", alice.user.id)
        .executeTakeFirstOrThrow();
      await db
        .insertInto("profile_photos")
        .values({ profile_id: aliceProfile.id, image: Buffer.from("photo-bytes") })
        .execute();
      await db
        .updateTable("profiles")
        .set({ visibility: "campus", profile_picture: PHOTO_URL, show_gender: true })
        .where("user_id", "=", alice.user.id)
        .execute();
      const open = await call(`/users/${alice.user.username}/photo`, bob.cookie);
      assert.equal(open.status, 200);
      assert.match(open.headers.get("content-type")!, /image\/webp/);
      assert.equal(Buffer.from(await open.arrayBuffer()).toString(), "photo-bytes");
      const listed = await (
        await call(`/users/${alice.user.username}`, bob.cookie, { json: true })
      ).json();
      assert.equal(listed.profile_picture, `/users/${alice.user.username}/photo`);

      assert.equal((await save({ visibility: "private" })).status, 200);
      for (const path of [
        `/users/${alice.user.username}`,
        `/users/${alice.user.username}/photo`,
      ]) {
        const hidden = await call(path, bob.cookie, { json: true });
        assert.equal(hidden.status, 404);
        const body = await hidden.json();
        assert.equal(body.error, "Profile not found");
        assert.ok(!JSON.stringify(body).includes("secret-bio-token"));
      }
      const html = await call(`/users/${alice.user.username}`, bob.cookie);
      assert.equal(html.status, 404);
      assert.match(await html.text(), /Profile not found/);
      const ownPhoto = await call(`/users/${alice.user.username}/photo`, alice.cookie);
      assert.equal(ownPhoto.status, 200);
      const ownJson = await (
        await call(`/users/${alice.user.username}`, alice.cookie, { json: true })
      ).json();
      assert.equal(ownJson.age, 47);
      assert.equal(ownJson.bio, "secret-bio-token");
      const ownPage = await call(`/users/${alice.user.username}`, alice.cookie);
      assert.equal(ownPage.status, 302);
      assert.equal(ownPage.headers.get("location"), "/profile");
    });

    await t.test("unsafe photo URLs are dropped and names are matched exactly", async () => {
      await db
        .updateTable("profiles")
        .set({ visibility: "campus", profile_picture: "javascript:alert(1)" })
        .where("user_id", "=", alice.user.id)
        .execute();
      const seen = await (
        await call(`/users/Privacy_Alice`, bob.cookie, { json: true })
      ).json();
      assert.equal(seen.username, "privacy_alice");
      assert.equal(seen.profile_picture, null);
      assert.equal((await call("/users/privacy_alice'", bob.cookie, { json: true })).status, 404);
      assert.equal((await call("/users/nope!", bob.cookie, { json: true })).status, 404);
    });

    await t.test("pronouns show on the public profile when set and are shared like gender", async () => {
      const userPage = async (cookie: string) =>
        (await call(`/users/${alice.user.username}`, cookie)).text();
      const unset = await userPage(bob.cookie);
      assert.equal(pageData(unset).person.pronouns, undefined);
      assert.doesNotMatch(unset, /Pronouns/);

      assert.equal((await save({ pronouns: "they/them" })).status, 200);
      assert.match(await userPage(bob.cookie), /<dt>Pronouns<\/dt><dd>they\/them<\/dd>/);
      // Bob is a friend; Cara is not.
      assert.equal((await save({ visibility: "friends" })).status, 200);
      assert.match(await userPage(bob.cookie), /they\/them/);
      assert.doesNotMatch(await userPage(cara.cookie), /they\/them/);
      assert.equal((await save({ show_gender: false })).status, 200);
      assert.doesNotMatch(await userPage(bob.cookie), /they\/them/);
      assert.equal(
        (await save({ visibility: "campus", show_gender: true, pronouns: "" })).status,
        200,
      );
    });

    await t.test("privacy updates reject bad values and keep unrelated edits", async () => {
      assert.equal((await save({ visibility: "campus" })).status, 200);
      const rejected = await save({ visibility: "everyone" });
      assert.equal(rejected.status, 400);
      assert.equal((await save({ show_age: "yes" })).status, 400);
      assert.equal((await save({ major: "Physics" })).status, 200);
      const saved = await (await call("/profile", alice.cookie, { json: true })).json();
      assert.equal(saved.visibility, "campus");
      assert.equal(saved.major, "Physics");
      assert.equal(saved.age, 47);
      const body = new URLSearchParams();
      body.append("visibility", "friends");
      body.append("show_age", "0");
      body.append("show_gender", "0");
      body.append("show_gender", "1");
      body.append("show_bio", "0");
      body.append("show_bio", "1");
      const form = await call("/profile/edit", alice.cookie, { method: "POST", body });
      assert.equal(form.status, 303);
      const after = await (await call("/profile", alice.cookie, { json: true })).json();
      assert.equal(after.visibility, "friends");
      assert.equal(after.show_age, false);
      assert.equal(after.show_gender, true);
      assert.equal(after.show_bio, true);
      assert.equal(after.major, "Physics");
      const edit = await (await call("/profile?edit=1", alice.cookie)).text();
      assert.match(edit, /Who can open your profile/);
      assert.match(edit, /Only me/);
    });

    await t.test("Friend Finder opens another student's profile, never your own", async () => {
      await db
        .updateTable("profiles")
        .set({ visibility: "campus", show_bio: true })
        .where("user_id", "=", alice.user.id)
        .execute();
      await db
        .updateTable("profiles")
        .set({ visibility: "campus" })
        .where("user_id", "=", bob.user.id)
        .execute();
  
      await db.deleteFrom("friends").execute();
      await db
        .insertInto("companion_types")
        .values({ user_id: alice.user.id, type: "friends" })
        .execute();
      const html = await (await call("/finder/friends", bob.cookie)).text();
      const card = finderCard(html);
      assert.match(card, /href="\/users\/privacy_alice"/);
      assert.doesNotMatch(card, /href="\/profile"/);
      assert.doesNotMatch(card, /Maya/);
      assert.match(card, /secret-bio-token/);

      await db
        .updateTable("profiles")
        .set({ visibility: "private" })
        .where("user_id", "=", alice.user.id)
        .execute();
      const hidden = await (await call("/finder/friends", bob.cookie)).text();
      assert.doesNotMatch(hidden, /privacy_alice/);
      assert.doesNotMatch(hidden, /secret-bio-token/);
      const fallback = finderCard(hidden);
      assert.doesNotMatch(fallback, /href="\/profile"/);
      assert.match(fallback, /href="\/discover"/);

      const own = await (await call("/finder/friends", alice.cookie)).text();
      assert.doesNotMatch(finderCard(own), /href="\/users\/privacy_alice"/);
    });

    await t.test("the database rejects an unknown visibility", async () => {
      await assert.rejects(
        sql`insert into profiles (user_id, age, class, gender, major, visibility) values (${cara.user.id}, 20, 'Junior', 'Other', 'CS', 'secret')`.execute(
          db,
        ),
        { code: "23514" },
      );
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

test("privacy settings apply on Discover, the finders, and the Friends page", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  type Privacy = {
    visibility: "campus" | "friends" | "private";
    show_age?: boolean;
    show_bio?: boolean;
  };

  // Every student is findable on Discover and both finders unless privacy hides them.
  async function student(username: string, privacy: Privacy) {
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
        age: 37,
        class: "Senior",
        gender: "Woman",
        major: "Everywhere Studies",
        bio: `${username}-bio-token`,
        profile_picture: PHOTO_URL,
        ...privacy,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await db
      .insertInto("profile_photos")
      .values({ profile_id: profile.id, image: Buffer.from(`photo of ${username}`) })
      .execute();
    await db
      .insertInto("study_finder")
      .values({ user_id: user.id, subject: "Algorithms", course: "ITSC 2214" })
      .execute();
    await db
      .insertInto("gaming_finder")
      .values({ user_id: user.id, games: "Chess", platforms: "PC" })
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

  const viewer = await student("pe_viewer", { visibility: "campus" });
  const open = await student("pe_open", { visibility: "campus" });
  const reserved = await student("pe_reserved", {
    visibility: "campus",
    show_age: false,
    show_bio: false,
  });
  const stranger = await student("pe_stranger", { visibility: "friends" });
  const friend = await student("pe_friend", { visibility: "friends" });
  const hidden = await student("pe_hidden", { visibility: "private" });
  const hiddenFriend = await student("pe_hidden_friend", { visibility: "private" });
  for (const other of [friend, hiddenFriend]) {
    await db
      .insertInto("friends")
      .values({
        profile_a_id: Math.min(viewer.profile.id, other.profile.id),
        profile_b_id: Math.max(viewer.profile.id, other.profile.id),
      })
      .execute();
  }
  await db
    .insertInto("friend_request")
    .values({ sender_id: hidden.profile.id, receiver_id: viewer.profile.id })
    .execute();

  function get(path: string, cookie = viewer.cookie, accept = "application/json") {
    return fetch(base + path, { redirect: "manual", headers: { cookie, accept } });
  }
  async function json<T = any>(path: string, cookie = viewer.cookie): Promise<T> {
    const response = await get(path, cookie);
    assert.equal(response.status, 200, path);
    return response.json();
  }
  function byName(people: any[], who: { user: { username: string } }) {
    const person = people.find((row) => row.username === who.user.username);
    assert.ok(person, `${who.user.username} is listed`);
    return person;
  }

  try {
    await t.test("Discover leaves out private profiles and withholds hidden details", async () => {
      const { people } = await json("/discover");
      assert.deepEqual(
        people.map((person: { username: string }) => person.username).sort(),
        ["pe_friend", "pe_open", "pe_reserved", "pe_stranger"],
      );
      assert.equal(byName(people, open).age, 37);
      assert.equal(byName(people, open).bio, "pe_open-bio-token");

      const shy = byName(people, reserved);
      assert.equal("age" in shy, false);
      assert.equal("bio" in shy, false);
      assert.equal(shy.major, "Everywhere Studies");

      const notFriend = byName(people, stranger);
      assert.equal("age" in notFriend, false);
      assert.equal("bio" in notFriend, false);
      assert.equal(notFriend.profilePicture, `/discover/${stranger.profile.id}/photo`);

      assert.equal(byName(people, friend).bio, "pe_friend-bio-token");
      assert.equal(byName(people, friend).age, 37);

      const html = await (await get("/discover", viewer.cookie, "text/html")).text();
      for (const token of ["pe_hidden", "pe_reserved-bio-token", "pe_stranger-bio-token"])
        assert.doesNotMatch(html, new RegExp(token));
      assert.match(html, /isn’t shared with you/);
    });

    await t.test("Discover search can't find a student by a bio they hide", async () => {
      for (const who of [reserved, stranger, hidden]) {
        const { people } = await json(`/discover?q=${who.user.username}-bio-token`);
        assert.deepEqual(people, [], who.user.username);
      }
      const { people } = await json("/discover?q=pe_friend-bio-token");
      assert.deepEqual(people.map((person: { username: string }) => person.username), ["pe_friend"]);
      assert.deepEqual((await json("/discover?q=pe_hidden")).people, []);
    });

    await t.test("private profile photos are not served on Discover", async () => {
      assert.equal((await get(`/discover/${hidden.profile.id}/photo`)).status, 404);
      assert.equal((await get(`/discover/${stranger.profile.id}/photo`)).status, 200);
    });

    for (const mode of ["study", "gaming"] as const) {
      await t.test(`the ${mode} finder hides private students, their photos, and hidden bios`, async () => {
        const { results } = await json(`/finder/${mode}`);
        assert.deepEqual(
          results.map((match: { username: string }) => match.username).sort(),
          ["pe_friend", "pe_open", "pe_reserved", "pe_stranger"],
        );
        assert.equal(byName(results, open).bio, "pe_open-bio-token");
        assert.equal(byName(results, friend).bio, "pe_friend-bio-token");
        assert.equal(byName(results, reserved).bio, null);
        assert.equal(byName(results, stranger).bio, null);
        assert.equal((await get(`/finder/${mode}/${hidden.user.id}/photo`)).status, 404);
        assert.equal((await get(`/finder/${mode}/${open.user.id}/photo`)).status, 200);
      });

      await t.test(`the ${mode} finder tells an "Only me" student nobody can find them`, async () => {
        const own = await (await get(`/finder/${mode}`, hidden.cookie, "text/html")).text();
        assert.match(own, /Your profile is set to Only me/);
        assert.match(own, /href="\/profile\?edit=1"/);
        const listed = await (await get(`/finder/${mode}`, open.cookie, "text/html")).text();
        assert.doesNotMatch(listed, /Your profile is set to Only me/);
      });
    }

    await t.test("Discover tells an \"Only me\" student nobody can find them", async () => {
      assert.equal((await json("/discover", hidden.cookie)).hiddenFromOthers, "private");
      assert.equal((await json("/discover")).hiddenFromOthers, null);
      const html = await (await get("/discover", hidden.cookie, "text/html")).text();
      assert.match(html, /Your profile is set to Only me/);
    });

    await t.test("the Friends page shows only the username of a private friend or requester", async () => {
      const connections = await json("/friends");
      const privateFriend = byName(connections.friends, hiddenFriend);
      assert.deepEqual(Object.keys(privateFriend).sort(), [
        "connection", "profileId", "profileOpen", "profilePicture", "requestId", "username",
      ]);
      assert.equal(privateFriend.profileOpen, false);
      assert.equal(privateFriend.profilePicture, null);
      const requester = connections.incoming[0];
      assert.equal(requester.username, "pe_hidden");
      assert.equal(requester.profileOpen, false);
      assert.equal("bio" in requester, false);
      assert.equal(typeof requester.requestId, "number");
      assert.equal(byName(connections.friends, friend).bio, "pe_friend-bio-token");

      const html = await (await get("/friends", viewer.cookie, "text/html")).text();
      assert.doesNotMatch(html, /pe_hidden_friend-bio-token|pe_hidden-bio-token/);
      assert.doesNotMatch(html, /href="\/users\/pe_hidden(_friend)?"/);
      assert.match(html, /href="\/users\/pe_friend"/);
      assert.match(html, /Private profile/);
      assert.match(html, new RegExp(`action="/friends/requests/${requester.requestId}/accept"`));
    });

    await t.test("the original friend APIs withhold private details too", async () => {
      const [request] = await json("/friends/request");
      assert.equal(request.username, "pe_hidden");
      assert.equal(request.bio, null);
      assert.equal(request.profile_picture, null);
      const list = await json("/friends/list");
      const privateFriend = byName(list, hiddenFriend);
      assert.equal(privateFriend.bio, null);
      assert.equal(privateFriend.profile_picture, null);
      assert.equal(byName(list, friend).bio, "pe_friend-bio-token");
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
