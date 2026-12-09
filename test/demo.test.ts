import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { NO_MIGRATIONS } from "kysely/migration";
import { createApp } from "../app.js";
import { createMigrator } from "../db/migrator.js";
import {
  DEMO_STUDENTS,
  DEMO_USERNAME,
  clearDemo,
  demoPassword,
  seedDemo,
} from "../lib/demo.js";
import { validateProfile } from "../src/features/profile/validation.js";
import {
  validateFriendProfile,
  validateGamingProfile,
  validateStudyProfile,
} from "../src/features/profile/companions/validation.js";
import type { FinderData } from "../src/features/finder/friends/finder.js";
import type { ThreadListData } from "../src/features/threads/threads.js";
import { createTestDatabase } from "./helpers/db.js";

test("demo students would pass the app's own form validation", () => {
  for (const student of DEMO_STUDENTS) {
    const { errors } = validateProfile({ ...student, age: String(student.age), bio: student.bio });
    assert.deepEqual(errors, {}, student.username);
    if (student.friends)
      assert.deepEqual(
        validateFriendProfile({ interests: student.friends.interest, hangouts: student.friends.hangouts }).errors,
        {},
        student.username,
      );
    if (student.study) assert.deepEqual(validateStudyProfile(student.study).errors, {}, student.username);
    if (student.gaming)
      assert.deepEqual(
        validateGamingProfile({ play_style: "Either", voice_chat: "Either", ...student.gaming }).errors,
        {},
        student.username,
      );
  }
});

test("demo data for presentations", async (t) => {
  const db = createTestDatabase();
  const migrator = createMigrator(db);
  const migration = await migrator.migrateToLatest();
  if (migration.error) throw migration.error;
  const previous = process.env.DEMO_MODE;
  process.env.DEMO_MODE = "1";
  const server = createApp({ db }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const count = async (table: "users" | "threads" | "threads_reply" | "profile_photos") =>
    (await db.selectFrom(table).select((eb) => eb.fn.countAll<string | number>().as("n")).executeTakeFirstOrThrow()).n;

  try {
    await t.test("seeding adds students, photos, threads, and connections once", async () => {
      assert.deepEqual(await seedDemo(db), { created: true });
      assert.equal(Number(await count("users")), DEMO_STUDENTS.length);
      assert.equal(Number(await count("profile_photos")), 4);
      assert.equal(Number(await count("threads")), 7);
      // Running it again changes nothing.
      assert.deepEqual(await seedDemo(db), { created: false });
      assert.equal(Number(await count("users")), DEMO_STUDENTS.length);
    });

    let cookie = "";
    await t.test("the sign-up and log-in pages offer a one-click demo log-in", async () => {
      for (const path of ["/", "/login", "/signup"]) {
        const html = await (await fetch(base + path)).text();
        assert.match(html, /Log in as norm/, path);
      }
      const res = await fetch(`${base}/login`, {
        method: "POST",
        redirect: "manual",
        body: new URLSearchParams({ login: DEMO_USERNAME, password: demoPassword() }),
      });
      assert.equal(res.status, 303);
      cookie = res.headers.getSetCookie().find((c) => c.startsWith("nn_session="))!.split(";")[0];
      assert.ok(cookie);
    });

    async function data<T>(path: string) {
      const html = await (await fetch(base + path, { headers: { cookie } })).text();
      return JSON.parse(html.match(/<script id="page-data" type="application\/json">(.*?)<\/script>/s)![1]) as T;
    }

    await t.test("the demo student sees a populated app", async () => {
      const { threads } = await data<{ threads: ThreadListData }>("/threads");
      assert.equal(threads.threads[0].title, "Anyone want to form an ITSC 2214 study group for the midterm?");
      assert.equal(threads.threads[0].createdLabel, "2h ago");
      assert.equal(threads.threads[0].replyCount, 2);
      assert.equal(threads.threads[0].author.photo, "/users/aisha_rahman/photo");
      assert.equal(threads.counts.all, 7);

      const { finder } = await data<{ finder: FinderData }>("/finder/friends");
      // Friends and pending requests don't show up on the finder.
      const names = finder.candidates.map((c) => c.username);
      for (const left of ["maya_patel", "jordan_ellis", "leo_chen", "aisha_rahman", "devon_w"])
        assert.ok(!names.includes(left), left);
      assert.ok(names.length >= 3);

      const friends = await (await fetch(`${base}/friends`, { headers: { cookie } })).text();
      assert.match(friends, /maya_patel/);
      assert.match(friends, /leo_chen/);

      const photo = await fetch(`${base}/users/maya_patel/photo`, { headers: { cookie } });
      assert.equal(photo.status, 200);
      assert.equal(photo.headers.get("content-type"), "image/webp");
    });

    await t.test("reset puts everything back, and clear removes only demo accounts", async () => {
      await fetch(`${base}/threads`, {
        method: "POST",
        headers: { cookie },
        body: new URLSearchParams({ category: "general", title: "Rehearsal post", body: "Testing" }),
      });
      await db
        .insertInto("users")
        .values({ username: "real_student", email: "real@charlotte.edu", password_hash: "x" })
        .execute();
      assert.equal(Number(await count("threads")), 8);
      await seedDemo(db, { reset: true });
      assert.equal(Number(await count("threads")), 7);
      assert.equal(await clearDemo(db), DEMO_STUDENTS.length);
      assert.equal(Number(await count("users")), 1);
    });

    await t.test("without DEMO_MODE there is no demo log-in", async () => {
      delete process.env.DEMO_MODE;
      const html = await (await fetch(`${base}/login`)).text();
      assert.doesNotMatch(html, /Log in as norm/);
      assert.doesNotMatch(html, new RegExp(demoPassword()));
    });
  } finally {
    if (previous === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = previous;
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    const rollback = await migrator.migrateTo(NO_MIGRATIONS);
    await db.destroy();
    if (rollback.error) throw rollback.error;
  }
});
