import { sql, type Kysely } from "kysely";
import type { Database } from "../../../../db/types.js";
import { splitList } from "../../profile/companions/companions.js";
import {
  FINDER_LIMIT,
  type FinderCandidate,
  type FinderData,
} from "./finder.js";
import { connectionWith, ownProfile, relationships } from "../../discover/discovery-helpers.js";
import { LIST_SEPARATOR, likePattern } from "../query-helpers.js";
import {
  hiddenFromOthers,
  presentProfile,
  type ProfileRecord,
} from "../../profile/privacy.js";

type Db = Kysely<Database>;

function inCommon(theirs: string[], mine: string[]) {
  const own = new Set(mine.map((item) => item.toLowerCase()));
  return theirs.filter((item) => own.has(item.toLowerCase()));
}

/** The viewer's interests, and whether other students can find them here. */
async function friendFinderViewer(db: Db, userId: number) {
  const [mine, friendsOn, hidden] = await Promise.all([
    db
      .selectFrom("friend_finder")
      .select("interest")
      .where("user_id", "=", userId)
      .executeTakeFirst(),
    db
      .selectFrom("companion_types")
      .select("type")
      .where("user_id", "=", userId)
      .where("type", "=", "friends")
      .executeTakeFirst(),
    hiddenFromOthers(db, userId),
  ]);
  return {
    myInterests: splitList(mine?.interest),
    hasFriendProfile: Boolean(mine),
    discoverable: Boolean(friendsOn && !hidden),
    hiddenFromOthers: hidden,
  };
}

/**
 * Students who turned on Friends in their profile and whose profiles the
 * viewer may see. Private and paused profiles are skipped, and age, gender, and bio
 * follow each student's privacy settings. Friends and students with a
 * pending request are left out, since they already appear on the Friends page.
 *
 * - `interest`: only students who listed this interest (any letter case)
 * - `q`: search username, major, class, interests, and favorite places
 *   (never bios, which may be hidden from the viewer)
 *
 * Students with the most interests in common come first, then the newest.
 */
export async function findCandidates(
  db: Db,
  viewerUserId: number,
  { q = "", interest = "" }: { q?: string; interest?: string } = {},
): Promise<FinderData> {
  const [me, viewer] = await Promise.all([
    ownProfile(db, viewerUserId),
    friendFinderViewer(db, viewerUserId),
  ]);
  const relations = me ? await relationships(db, me.id) : { friends: [], requests: [] };
  const excluded = new Set<number>();
  for (const row of relations.friends) excluded.add(row.profile_a_id).add(row.profile_b_id);
  for (const row of relations.requests) excluded.add(row.sender_id).add(row.receiver_id);

  const myList = viewer.myInterests.map((item) => item.toLowerCase()).join(LIST_SEPARATOR);
  const sharedCount = sql<number>`cardinality(array(
    select unnest(string_to_array(lower(coalesce(friend_finder.interest, '')), ${LIST_SEPARATOR}))
    intersect
    select unnest(string_to_array(${myList}::text, ${LIST_SEPARATOR}))
  ))`;

  let query = db
    .selectFrom("profiles")
    .innerJoin("users", "users.id", "profiles.user_id")
    .innerJoin("companion_types", "companion_types.user_id", "profiles.user_id")
    .leftJoin("friend_finder", "friend_finder.user_id", "profiles.user_id")
    .select([
      "profiles.id",
      "profiles.user_id",
      "profiles.profile_picture",
      "profiles.bio",
      "profiles.age",
      "profiles.class",
      "profiles.gender",
      "profiles.major",
      "profiles.visibility",
      "profiles.show_age",
      "profiles.show_gender",
      "profiles.show_bio",
      "profiles.paused",
      "users.username",
      "friend_finder.interest",
      "friend_finder.hangouts",
    ])
    .where("companion_types.type", "=", "friends")
    .where("profiles.user_id", "!=", viewerUserId)
    .where("profiles.visibility", "!=", "private")
    .where("profiles.paused", "=", false);
  if (excluded.size) query = query.where("profiles.id", "not in", [...excluded]);

  const wanted = interest.trim().toLowerCase();
  if (wanted)
    query = query.where(
      sql<boolean>`${wanted} = any(string_to_array(lower(friend_finder.interest), ${LIST_SEPARATOR}))`,
    );
  const text = q.trim();
  if (text) {
    const pattern = likePattern(text);
    query = query.where((eb) =>
      eb.or([
        eb("users.username", "ilike", pattern),
        eb("profiles.major", "ilike", pattern),
        eb("profiles.class", "ilike", pattern),
        eb("friend_finder.interest", "ilike", pattern),
        eb("friend_finder.hangouts", "ilike", pattern),
      ]),
    );
  }

  // Fetch extra rows in case some profiles turn out not to be visible.
  const rows: (ProfileRecord & { interest: string | null; hangouts: string | null })[] =
    await query
      .orderBy(sharedCount, "desc")
      .orderBy("profiles.id", "desc")
      .limit(FINDER_LIMIT * 2)
      .execute();

  const noFriends = new Set<number>();
  const candidates: FinderCandidate[] = [];
  for (const row of rows) {
    if (candidates.length >= FINDER_LIMIT) break;
    const person = presentProfile(row, {
      userId: viewerUserId,
      friendProfileIds: noFriends,
    });
    if (!person) continue;
    const interests = splitList(row.interest);
    candidates.push({
      kind: "friends",
      profileId: row.id,
      username: person.username,
      // Always "none" while friends and pending requests are left out above,
      // but the card follows the same rules as Discover if that changes.
      ...connectionWith(relations, me?.id, row.id),
      class: person.class,
      major: person.major,
      profilePicture: person.profile_picture,
      age: person.age,
      bio: person.bio,
      hidden: person.hidden,
      interests,
      hangouts: splitList(row.hangouts),
      shared: inCommon(interests, viewer.myInterests),
    });
  }
  return {
    signedIn: true,
    hasProfile: !!me,
    candidates,
    q: text,
    interest: interest.trim(),
    ...viewer,
  };
}
