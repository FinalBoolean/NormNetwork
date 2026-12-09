import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import { returnPath } from "../src/features/discover/discovery-helpers.js";
import { orderedPair } from "../src/features/friends/queries.js";
import { createSession, SESSION_COOKIE } from "../src/features/auth/sessions.js";
import type { Relationship } from "../src/features/discover/discovery.js";
import type { GamingMatch } from "../src/features/finder/gaming/gaming-finder.js";
import type { StudyMatch } from "../src/features/finder/study/study-finder.js";
import { createTestDatabase } from "./helpers/db.js";

test("Connect only redirects back to pages that show a Connect control", () => {
  for (const path of [
    "/discover?q=chess&page=2",
    "/finder/friends?sent=1",
    "/finder/study?q=algo&course=ITSC+3155&page=2#study-buddy-12-card",
    "/finder/gaming?game=Valorant&platform=PC#gaming-partner-7-card",
    "/users/niner_maya",
    "/users/Niner.Maya",
  ]) assert.equal(returnPath(path, "/fallback"), path, path);

  for (const path of [
    "https://example.test/",
    "//example.test/users/abc",
    "/users/ab", // too short to be a username
    "/users/abc/photo",
    "/users/abc%2F..",
    "/users/abc?x=1#<script>",
    "/finder/study#",
    "/profile",
    "/users/abc\r\nLocation: https://example.test/",
    "/users/abc\\example.test",
    undefined,
    ["/discover"],
  ]) assert.equal(returnPath(path, "/fallback"), "/fallback", String(path));
});

test("Connect works from finder cards and profile pages", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  /** A campus-visible student who is on both the Study and Gaming finders. */
  async function student(username: string, { profile = true } = {}) {
    const user = await db.insertInto("users").values({
      username, email: `${username}@charlotte.edu`, password_hash: "unused-in-this-test",
    }).returningAll().executeTakeFirstOrThrow();
    const saved = profile ? await db.insertInto("profiles").values({
      user_id: user.id, age: 20, class: "Junior", gender: "Other",
      major: "Computer Science", bio: `${username} bio`, visibility: "campus",
    }).returningAll().executeTakeFirstOrThrow() : null;
    if (saved) {
      await db.insertInto("study_finder").values({
        user_id: user.id, subject: "Algorithms", course: "ITSC 3155",
        additional_info: null, availability: null, meeting_place: null,
      }).execute();
      await db.insertInto("gaming_finder").values({
        user_id: user.id, games: "Valorant", platforms: "PC", rank: null,
        main_character: null, main_role: null, play_style: null, voice_chat: null, availability: null,
      }).execute();
      await db.insertInto("companion_types")
        .values([{ user_id: user.id, type: "study" }, { user_id: user.id, type: "gaming" }]).execute();
    }
    const { token } = await createSession(db, user.id);
    return { user, profile: saved, cookie: `${SESSION_COOKIE}=${token}` };
  }

  // A newcomer first, so profile IDs differ from user IDs.
  const newcomer = await student("connect_newcomer", { profile: false });
  const viewer = await student("connect_viewer");
  const maya = await student("connect_maya");
  const jordan = await student("connect_jordan");
  const friend = await student("connect_friend");
  assert.notEqual(maya.user.id, maya.profile!.id);

  const [a, b] = orderedPair(viewer.profile!.id, friend.profile!.id);
  await db.insertInto("friends").values({ profile_a_id: a, profile_b_id: b }).execute();
  // Jordan already asked the viewer.
  const incoming = await db.insertInto("friend_request")
    .values({ sender_id: jordan.profile!.id, receiver_id: viewer.profile!.id })
    .returningAll().executeTakeFirstOrThrow();

  async function page(path: string, cookie = viewer.cookie) {
    const res = await fetch(base + path, { redirect: "manual", headers: { cookie, accept: "text/html" } });
    assert.equal(res.status, 200, path);
    return res.text();
  }
  async function json<T>(path: string, cookie = viewer.cookie): Promise<T> {
    const res = await fetch(base + path, { headers: { cookie, accept: "application/json" } });
    assert.equal(res.status, 200, path);
    return res.json() as Promise<T>;
  }
  /** Submits a form the way a browser does, without following the redirect. */
  function submit(action: string, returnTo: string, cookie = viewer.cookie) {
    return fetch(base + action, {
      method: "POST", redirect: "manual",
      headers: { cookie, accept: "text/html,application/xhtml+xml" },
      body: new URLSearchParams({ returnTo }),
    });
  }
  /** One card's markup, from its id to the end of the article. */
  function card(html: string, id: string) {
    const start = html.indexOf(`id="${id}"`);
    assert.ok(start >= 0, id);
    return html.slice(start, html.indexOf("</article>", start));
  }
  const unescape = (value: string) => value.replaceAll("&amp;", "&");
  function connectForm(markup: string) {
    const action = markup.match(/<form[^>]*action="(\/friends\/requests\/\d+)"/)?.[1];
    const returnTo = markup.match(/name="returnTo" value="([^"]*)"/)?.[1];
    assert.ok(action && returnTo, "Connect form");
    return { action, returnTo: unescape(returnTo) };
  }

  try {
    await t.test("Study finder cards show where you stand with each student", async () => {
      const { results } = await json<{ results: StudyMatch[] }>("/finder/study");
      const byName = new Map(results.map((match) => [match.username, match]));
      assert.deepEqual(
        [...byName.values()].map(({ username, profile_id, connection, request_id }) =>
          ({ username, profile_id, connection, request_id })),
        [
          { username: "connect_friend", profile_id: friend.profile!.id, connection: "friends", request_id: null },
          { username: "connect_jordan", profile_id: jordan.profile!.id, connection: "incoming", request_id: incoming.id },
          { username: "connect_maya", profile_id: maya.profile!.id, connection: "none", request_id: null },
        ],
      );

      const html = await page("/finder/study");
      assert.match(card(html, `study-buddy-${friend.user.id}-card`), /Connected/);
      const jordanCard = card(html, `study-buddy-${jordan.user.id}-card`);
      assert.match(jordanCard, /Wants to connect with you/);
      assert.match(jordanCard, new RegExp(`action="/friends/requests/${incoming.id}/accept"`));
      // Uses Discover's route with the student's profile ID, never their account ID.
      const form = connectForm(card(html, `study-buddy-${maya.user.id}-card`));
      assert.equal(form.action, `/friends/requests/${maya.profile!.id}`);
      assert.equal(form.returnTo, `/finder/study#study-buddy-${maya.user.id}-card`);
      assert.doesNotMatch(html, /name="receiver_id"/);
    });

    await t.test("Connect on a Study finder card comes back to the same filtered page and card", async () => {
      const path = "/finder/study?q=Algorithms&course=ITSC+3155";
      const form = connectForm(card(await page(path), `study-buddy-${maya.user.id}-card`));
      assert.equal(form.returnTo, `${path}#study-buddy-${maya.user.id}-card`);
      const sent = await submit(form.action, form.returnTo);
      assert.equal(sent.status, 303);
      assert.equal(sent.headers.get("location"), form.returnTo);

      const after = card(await page(path), `study-buddy-${maya.user.id}-card`);
      assert.match(after, /Request sent/);
      assert.doesNotMatch(after, /action="\/friends\/requests\/\d+"/);
      assert.match(after, /action="\/friends\/requests\/\d+\/cancel"/);
      const stored = await db.selectFrom("friend_request").selectAll()
        .where("sender_id", "=", viewer.profile!.id).where("receiver_id", "=", maya.profile!.id)
        .executeTakeFirstOrThrow();
      assert.equal(stored.status, "pending");
    });

    await t.test("Accepting from a Gaming finder card comes back to that card as Connected", async () => {
      const path = "/finder/gaming?game=Valorant";
      const id = `gaming-partner-${jordan.user.id}-card`;
      const before = card(await page(path), id);
      const returnTo = unescape(before.match(/name="returnTo" value="([^"]*)"/)![1]);
      assert.equal(returnTo, `${path}#${id}`);
      const accepted = await submit(`/friends/requests/${incoming.id}/accept`, returnTo);
      assert.equal(accepted.status, 303);
      assert.equal(accepted.headers.get("location"), returnTo);
      assert.match(card(await page(path), id), /Connected/);

      const { results } = await json<{ results: GamingMatch[] }>("/finder/gaming");
      const statuses = Object.fromEntries(results.map((match) => [match.username, match.connection]));
      assert.deepEqual(statuses, { connect_friend: "friends", connect_jordan: "friends", connect_maya: "sent" });
      // The other side sees the request the viewer sent from the Study finder.
      const mayaView = await json<{ results: GamingMatch[] }>("/finder/gaming", maya.cookie);
      assert.equal(mayaView.results.find((match) => match.username === "connect_viewer")!.connection, "incoming");
    });

    await t.test("students without a profile are pointed to /profile instead of a Connect form", async () => {
      for (const path of ["/finder/study", "/finder/gaming", "/users/connect_maya"]) {
        const html = await page(path, newcomer.cookie);
        assert.match(html, /href="\/profile">Create profile to connect</, path);
        assert.doesNotMatch(html, /action="\/friends\/requests/, path);
      }
    });

    await t.test("/users/:username sends a request and comes back to the profile", async () => {
      const other = await student("connect_profile_target");
      const path = `/users/${other.user.username}`;
      const html = await page(path);
      const form = connectForm(html);
      assert.equal(form.action, `/friends/requests/${other.profile!.id}`);
      assert.equal(form.returnTo, path);

      const sent = await submit(form.action, form.returnTo);
      assert.equal(sent.status, 303);
      assert.equal(sent.headers.get("location"), path);
      assert.match(await page(path), /Request sent/);

      // The other student answers from the viewer's profile page.
      const theirs = await page(`/users/${viewer.user.username}`, other.cookie);
      const requestId = theirs.match(/action="\/friends\/requests\/(\d+)\/accept"/)?.[1];
      assert.ok(requestId);
      assert.match(theirs, /Wants to connect with you/);
      const accepted = await submit(`/friends/requests/${requestId}/accept`, `/users/${viewer.user.username}`, other.cookie);
      assert.equal(accepted.status, 303);
      assert.equal(accepted.headers.get("location"), `/users/${viewer.user.username}`);
      assert.match(await page(`/users/${viewer.user.username}`, other.cookie), /Connected/);
      assert.match(await page(path), /Connected/);
    });

    await t.test("only the sender can cancel a pending request, and Connect works again after", async () => {
      const target = await student("connect_cancel_target");
      const outsider = await student("connect_cancel_outsider");
      const path = `/users/${target.user.username}`;
      assert.equal((await submit(connectForm(await page(path)).action, path)).status, 303);
      const action = (await page(path)).match(/action="(\/friends\/requests\/\d+\/cancel)"/)?.[1];
      assert.ok(action, "Cancel form");
      const pending = () => db.selectFrom("friend_request").selectAll()
        .where("sender_id", "=", viewer.profile!.id).where("receiver_id", "=", target.profile!.id).execute();

      for (const other of [target, outsider])
        assert.equal((await submit(action, path, other.cookie)).status, 403);
      assert.equal((await pending()).length, 1);

      const cancelled = await submit(action, path);
      assert.equal(cancelled.status, 303);
      assert.equal(cancelled.headers.get("location"), path);
      assert.deepEqual(await pending(), []);
      assert.equal((await submit(action, path)).status, 404);

      const form = connectForm(await page(path));
      assert.equal(form.action, `/friends/requests/${target.profile!.id}`);
      assert.equal((await submit(form.action, path)).status, 303);
      assert.match(await page(path), /Request sent/);
    });

    await t.test("cancelling an accepted request leaves the friendship alone", async () => {
      const target = await student("connect_cancel_accepted");
      const path = `/users/${target.user.username}`;
      assert.equal((await submit(connectForm(await page(path)).action, path)).status, 303);
      const request = await db.selectFrom("friend_request").selectAll()
        .where("sender_id", "=", viewer.profile!.id).where("receiver_id", "=", target.profile!.id)
        .executeTakeFirstOrThrow();
      assert.equal((await submit(`/friends/requests/${request.id}/accept`, path, target.cookie)).status, 303);

      assert.equal((await submit(`/friends/requests/${request.id}/cancel`, path)).status, 409);
      const [a, b] = orderedPair(viewer.profile!.id, target.profile!.id);
      assert.ok(await db.selectFrom("friends").selectAll()
        .where("profile_a_id", "=", a).where("profile_b_id", "=", b).executeTakeFirst());
      assert.equal((await db.selectFrom("friend_request").select("status")
        .where("id", "=", request.id).executeTakeFirstOrThrow()).status, "accepted");
      assert.match(await page(path), /Connected/);
    });

    await t.test("the profile page's relationship is only in the HTML page data, not the JSON profile", async () => {
      const html = await page("/users/connect_friend");
      const data = JSON.parse(html.match(/<script id="page-data" type="application\/json">(.*?)<\/script>/s)![1]);
      const relationship: Relationship = data.relationship;
      assert.deepEqual(relationship, {
        profileId: friend.profile!.id, username: "connect_friend",
        hasProfile: true, connection: "friends", requestId: null,
      });
      const profile = await json<Record<string, unknown>>("/users/connect_friend");
      for (const key of ["profileId", "connection", "requestId", "relationship"])
        assert.ok(!(key in profile), key);
    });

    await t.test("a stale Connect for someone you're already friends with is refused", async () => {
      const res = await submit(`/friends/requests/${friend.profile!.id}`, "/users/connect_friend");
      assert.equal(res.status, 409);
      assert.equal((await db.selectFrom("friend_request").selectAll()
        .where("sender_id", "=", viewer.profile!.id).where("receiver_id", "=", friend.profile!.id).execute()).length, 0);
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    const rollback = await migrator.migrateTo(NO_MIGRATIONS);
    await db.destroy();
    if (rollback.error) throw rollback.error;
  }
});
