import { sql, type Kysely } from "kysely";
import type { Database } from "../../../../db/types.js";
import { MIN_DATING_AGE, splitList } from "../../profile/companions/companions.js";
import { LIST_SEPARATOR } from "../query-helpers.js";
import {
  hiddenFromOthers,
  LISTED_VISIBILITIES,
  presentProfile,
  viewerFor,
  type Viewer,
} from "../../profile/privacy.js";
import {
  DATING_FINDER_LIMIT,
  type DatingCandidate,
  type DatingFinderData,
  type DatingMatch,
  type DatingStatus,
} from "./dating-finder.js";

// Dating finder queries. Tables: dating_preferences, dating_likes, profiles,
// users, companion_types, friend_finder

type Db = Kysely<Database>;

/** The DATING_INTERESTS choice that covers each gender. "Everyone" covers all of them. */
const INTEREST_FOR_GENDER: Record<string, string> = {
  Woman: "Women",
  Man: "Men",
  "Non-binary": "Non-binary people",
};
const GENDER_FOR_INTEREST = Object.fromEntries(
  Object.entries(INTEREST_FOR_GENDER).map(([gender, interest]) => [interest, gender]),
);

interface DatingViewer {
  userId: number;
  age: number;
  gender: string;
  interestedIn: string[];
  ageMin: number;
  ageMax: number;
  lookingFor: string;
}

/** The looking student's profile and dating preferences, and whether they can use the finder. */
async function datingViewer(
  db: Db,
  userId: number,
): Promise<{ status: DatingStatus; me?: DatingViewer }> {
  const row = await db
    .selectFrom("profiles as p")
    .leftJoin("dating_preferences as dp", "dp.user_id", "p.user_id")
    .leftJoin("companion_types as ct", (join) =>
      join.onRef("ct.user_id", "=", "p.user_id").on("ct.type", "=", "dating"),
    )
    .select([
      "p.age",
      "p.gender",
      "dp.interested_in",
      "dp.age_min",
      "dp.age_max",
      "dp.looking_for",
      "ct.type as dating_on",
    ])
    .where("p.user_id", "=", userId)
    .executeTakeFirst();
  if (!row) return { status: "no_profile" };
  if (row.age < MIN_DATING_AGE) return { status: "too_young" };
  if (
    !row.dating_on ||
    row.interested_in === null ||
    row.age_min === null ||
    row.age_max === null ||
    row.looking_for === null
  )
    return { status: "needs_setup" };
  return {
    status: "ready",
    me: {
      userId,
      age: row.age,
      gender: row.gender,
      interestedIn: splitList(row.interested_in),
      ageMin: row.age_min,
      ageMax: row.age_max,
      lookingFor: row.looking_for,
    },
  };
}

/**
 * Students who can be found on the Dating finder: 18 or older, dating
 * preferences saved and Dating turned on, and a profile that isn't
 * "Only me" or paused.
 */
function discoverableDaters(db: Db) {
  return db
    .selectFrom("dating_preferences as dp")
    .innerJoin("profiles as p", "p.user_id", "dp.user_id")
    .innerJoin("users as u", "u.id", "dp.user_id")
    .innerJoin("companion_types as ct", (join) =>
      join.onRef("ct.user_id", "=", "dp.user_id").on("ct.type", "=", "dating"),
    )
    .where("p.visibility", "in", LISTED_VISIBILITIES)
    .where("p.paused", "=", false)
    .where("p.age", ">=", MIN_DATING_AGE);
}

/** Daters who fit the viewer's preferences and whose preferences the viewer fits. */
function suitedTo(db: Db, me: DatingViewer) {
  let query = discoverableDaters(db)
    .where("dp.user_id", "!=", me.userId)
    .where("p.age", ">=", me.ageMin)
    .where("p.age", "<=", me.ageMax)
    .where("dp.age_min", "<=", me.age)
    .where("dp.age_max", ">=", me.age);

  if (!me.interestedIn.includes("Everyone")) {
    const genders = me.interestedIn
      .map((interest) => GENDER_FOR_INTEREST[interest])
      .filter(Boolean);
    // Preferences always hold at least one choice, but never match everyone by accident.
    query = genders.length ? query.where("p.gender", "in", genders) : query.where(sql<boolean>`false`);
  }

  const theyWant = ["Everyone"];
  if (INTEREST_FOR_GENDER[me.gender]) theyWant.push(INTEREST_FOR_GENDER[me.gender]);
  return query.where(
    sql<boolean>`string_to_array(dp.interested_in, ${LIST_SEPARATOR}) && array[${sql.join(theyWant)}]::text[]`,
  );
}

const CARD_COLUMNS = [
  "dp.user_id",
  "dp.looking_for",
  "p.id",
  "p.profile_picture",
  "p.bio",
  "p.age",
  "p.class",
  "p.gender",
  "p.major",
  "p.pronouns",
  "p.visibility",
  "p.show_age",
  "p.show_gender",
  "p.show_bio",
  "p.paused",
  "u.username",
] as const;

/**
 * Up to DATING_FINDER_LIMIT students to show the viewer, one card at a time.
 * Leaves out students the viewer already liked or passed on, and students who
 * passed on the viewer. Students looking for the same thing come first, then
 * the newest profiles.
 */
async function findDatingCandidates(db: Db, me: DatingViewer, viewer: Viewer) {
  const rows = await suitedTo(db, me)
    .leftJoin("friend_finder as ff", "ff.user_id", "dp.user_id")
    .select([...CARD_COLUMNS, "ff.interest"])
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom("dating_likes as mine")
            .select("mine.to_user_id")
            .whereRef("mine.to_user_id", "=", "dp.user_id")
            .where("mine.from_user_id", "=", me.userId),
        ),
      ),
    )
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom("dating_likes as theirs")
            .select("theirs.from_user_id")
            .whereRef("theirs.from_user_id", "=", "dp.user_id")
            .where("theirs.to_user_id", "=", me.userId)
            .where("theirs.liked", "=", false),
        ),
      ),
    )
    .orderBy(sql`dp.looking_for = ${me.lookingFor}`, "desc")
    .orderBy("p.id", "desc")
    .limit(DATING_FINDER_LIMIT)
    .execute();

  const candidates: DatingCandidate[] = [];
  for (const row of rows) {
    const person = presentProfile(row, viewer);
    if (!person) continue;
    candidates.push({
      userId: row.user_id,
      username: person.username,
      age: person.age,
      pronouns: person.pronouns,
      class: person.class,
      major: person.major,
      bio: person.bio,
      profilePicture: person.profile_picture,
      lookingFor: row.looking_for,
      interests: splitList(row.interest),
    });
  }
  return candidates;
}

/** Students the viewer and they both liked, newest match first, while both can still be found. */
async function findDatingMatches(db: Db, userId: number, viewer: Viewer) {
  const rows = await discoverableDaters(db)
    .innerJoin("dating_likes as mine", (join) =>
      join
        .onRef("mine.to_user_id", "=", "dp.user_id")
        .on("mine.from_user_id", "=", userId)
        .on("mine.liked", "=", true),
    )
    .innerJoin("dating_likes as theirs", (join) =>
      join
        .onRef("theirs.from_user_id", "=", "dp.user_id")
        .on("theirs.to_user_id", "=", userId)
        .on("theirs.liked", "=", true),
    )
    .select(CARD_COLUMNS)
    .orderBy(sql`greatest(mine.created_at, theirs.created_at)`, "desc")
    .execute();
  const matches: DatingMatch[] = [];
  for (const row of rows) {
    const person = presentProfile(row, viewer);
    if (person)
      matches.push({
        userId: row.user_id,
        username: person.username,
        profilePicture: person.profile_picture,
      });
  }
  return matches;
}

/** Everything the Dating finder page needs. `matchedId` comes from ?matched= after a like. */
export async function datingFinderData(
  db: Db,
  userId: number,
  matchedId?: number,
): Promise<DatingFinderData> {
  const [{ status, me }, hidden] = await Promise.all([
    datingViewer(db, userId),
    hiddenFromOthers(db, userId),
  ]);
  if (!me) return { status, candidates: [], matches: [], hiddenFromOthers: hidden };
  const viewer = await viewerFor(db, userId);
  const [candidates, matches] = await Promise.all([
    findDatingCandidates(db, me, viewer),
    findDatingMatches(db, userId, viewer),
  ]);
  return {
    status,
    candidates,
    matches,
    matchedWith: matches.find((match) => match.userId === matchedId)?.username,
    myLookingFor: me.lookingFor,
    hiddenFromOthers: hidden,
  };
}

/**
 * Profile IDs of the students this profile is matched with: both liked each
 * other and both still have Dating turned on. Matches may message each other.
 */
export async function matchedProfileIds(db: Db, profileId: number): Promise<Set<number>> {
  const rows = await db
    .selectFrom("profiles as me")
    .innerJoin("dating_likes as mine", "mine.from_user_id", "me.user_id")
    .innerJoin("dating_likes as theirs", (join) =>
      join
        .onRef("theirs.from_user_id", "=", "mine.to_user_id")
        .onRef("theirs.to_user_id", "=", "mine.from_user_id"),
    )
    .innerJoin("profiles as them", "them.user_id", "mine.to_user_id")
    .innerJoin("companion_types as my_ct", (join) =>
      join.onRef("my_ct.user_id", "=", "me.user_id").on("my_ct.type", "=", "dating"),
    )
    .innerJoin("companion_types as their_ct", (join) =>
      join.onRef("their_ct.user_id", "=", "them.user_id").on("their_ct.type", "=", "dating"),
    )
    .select("them.id")
    .where("me.id", "=", profileId)
    .where("mine.liked", "=", true)
    .where("theirs.liked", "=", true)
    .execute();
  return new Set(rows.map((row) => row.id));
}

export type LikeResult =
  | { status: Exclude<DatingStatus, "ready"> }
  | { status: "not_found" }
  | { status: "ready"; matched: boolean };

/**
 * Saves the viewer's like (`liked`) or pass on another student. A like needs
 * the two students to fit each other's preferences; a pass only needs the
 * other student to have dating preferences, so a match can always be undone.
 */
export async function decide(
  db: Db,
  userId: number,
  targetId: number,
  liked: boolean,
): Promise<LikeResult> {
  return db.transaction().execute(async (trx) => {
    const { status, me } = await datingViewer(trx, userId);
    if (!me) return { status: status as Exclude<DatingStatus, "ready"> };
    if (targetId === userId) return { status: "not_found" };

    const target = liked
      ? await suitedTo(trx, me)
          .select("dp.user_id")
          .where("dp.user_id", "=", targetId)
          .executeTakeFirst()
      : await trx
          .selectFrom("dating_preferences")
          .select("user_id")
          .where("user_id", "=", targetId)
          .executeTakeFirst();
    if (!target) return { status: "not_found" };

    await trx
      .insertInto("dating_likes")
      .values({ from_user_id: userId, to_user_id: targetId, liked })
      .onConflict((oc) =>
        oc
          .columns(["from_user_id", "to_user_id"])
          .doUpdateSet({ liked, created_at: sql`CURRENT_TIMESTAMP` }),
      )
      .execute();

    const likedBack = liked
      ? await trx
          .selectFrom("dating_likes")
          .select("liked")
          .where("from_user_id", "=", targetId)
          .where("to_user_id", "=", userId)
          .where("liked", "=", true)
          .executeTakeFirst()
      : undefined;
    return { status: "ready", matched: Boolean(likedBack) };
  });
}
