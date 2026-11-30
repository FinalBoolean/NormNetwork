import type { Request } from "express";
import type { ExpressionBuilder, Kysely } from "kysely";
import type { Database } from "../db/types.js";
import type { ConnectionTarget, DiscoveryPerson } from "../src/discovery.js";
import { HttpError } from "../middleware/errors.js";
import { PHOTO_URL } from "./profile-photo.js";
import {
  LISTED_VISIBILITIES, sharedWith, type PrivacySettings, type Viewer,
} from "./profile-privacy.js";

export function discoveryContext(req: Request) {
  if (!req.user) throw new HttpError(401, "You need to log in first.");
  const db = req.app.locals.db;
  if (!db) throw new HttpError(503, "Connections are unavailable: the database isn't connected.");
  return { db, userId: req.user.id };
}

export const wantsJson = (req: Request) =>
  req.is("application/json") || req.accepts(["html", "json"]) === "json";

export function positiveId(value: unknown, label = "Profile ID") {
  const number = typeof value === "number" ? value
    : typeof value === "string" && /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number < 1 || number > 2147483647)
    throw new HttpError(400, `${label} must be a positive integer.`);
  return number;
}

// Only these local pages may receive a form redirect, including their
// search/filter/page state and an optional #anchor back to the card. Usernames
// follow USERNAME_PATTERN in lib/validation.ts, so they never contain "/".
const RETURN_PATH =
  /^\/(discover|friends|finder\/(friends|study|gaming)|users\/[A-Za-z0-9_.]{3,30})(\?[^\r\n#\\]*)?(#[A-Za-z][\w-]*)?$/;

export function returnPath(value: unknown, fallback: string) {
  if (typeof value === "string" && RETURN_PATH.test(value)) return value;
  return fallback;
}

export const ownProfile = (db: Kysely<Database>, userId: number) =>
  db.selectFrom("profiles").select("id").where("user_id", "=", userId).executeTakeFirst();

/** Columns of another student needed to show them on Discover or the Friends page. */
export const PERSON_COLUMNS = [
  "users.username", "profiles.user_id", "profiles.age", "profiles.class", "profiles.major",
  "profiles.bio", "profiles.profile_picture", "profiles.visibility", "profiles.show_age",
  "profiles.show_gender", "profiles.show_bio", "profiles.paused",
] as const;

export type PersonRecord = PrivacySettings & {
  username: string;
  age: number;
  class: string;
  major: string;
  bio: string | null;
  profile_picture: string | null;
};

/** Other students who can be found: "Only me" and paused profiles never appear. */
export function peopleQuery(db: Kysely<Database>) {
  return db.selectFrom("profiles")
    .innerJoin("users", "users.id", "profiles.user_id")
    .select(["profiles.id", ...PERSON_COLUMNS])
    .where("profiles.visibility", "in", LISTED_VISIBILITIES)
    .where("profiles.paused", "=", false);
}

export function profilePhotoUrl(profileId: number, profilePicture: string | null) {
  if (profilePicture === PHOTO_URL) return `/discover/${profileId}/photo`;
  if (!profilePicture) return null;
  try {
    const url = new URL(profilePicture);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password)
      return profilePicture;
  } catch { /* Older invalid values use the initials fallback. */ }
  return null;
}

type Relations = {
  friends: Selectable<Database["friends"]>[];
  requests: Selectable<Database["friend_request"]>[];
};

const NO_RELATIONS: Relations = { friends: [], requests: [] };

/** The viewer's friendships and pending requests, in either direction. */
export async function relationships(db: Kysely<Database>, profileId: number): Promise<Relations> {
  const friends = await db.selectFrom("friends").selectAll()
    .where((eb) => eb.or([eb("profile_a_id", "=", profileId), eb("profile_b_id", "=", profileId)]))
    .execute();
  const requests = await db.selectFrom("friend_request").selectAll()
    .where("status", "=", "pending")
    .where((eb) => eb.or([eb("sender_id", "=", profileId), eb("receiver_id", "=", profileId)]))
    .orderBy("id", "desc").execute();
  return { friends, requests };
}

/** Where the viewer stands with another student, from the viewer's relationships(). */
export function connectionWith(
  relations: Relations,
  viewerProfileId: number | undefined,
  otherProfileId: number,
): Pick<ConnectionTarget, "connection" | "requestId"> {
  const friend = relations.friends.some((row) =>
    row.profile_a_id === otherProfileId || row.profile_b_id === otherProfileId);
  if (friend) return { connection: "friends", requestId: null };
  const request = relations.requests.find((row) =>
    row.sender_id === otherProfileId || row.receiver_id === otherProfileId);
  if (!request) return { connection: "none", requestId: null };
  return { connection: request.sender_id === viewerProfileId ? "sent" : "incoming", requestId: request.id };
}

/**
 * Loads the viewer's relationships once, for labeling every student on a page
 * with Connect, Request sent, Accept/Decline, or Connected.
 */
export async function viewerConnections(db: Kysely<Database>, userId: number) {
  const me = await ownProfile(db, userId);
  const relations = me ? await relationships(db, me.id) : NO_RELATIONS;
  return {
    hasProfile: !!me,
    with: (otherProfileId: number) => connectionWith(relations, me?.id, otherProfileId),
  };
}

export function presentPerson(
  person: PersonRow,
  profileId?: number,
  relations: Relations = NO_RELATIONS,
): DiscoveryPerson {
  return {
    ...person,
    profilePicture: profilePhotoUrl(person.profileId, person.profilePicture),
    ...connectionWith(relations, profileId, person.profileId),
  };
}

/**
 * A student as this viewer may see them. An "Only me" or paused profile still
 * shows its username, so pending requests and friendships can be answered,
 * but nothing else.
 */
export function presentPerson(
  person: PersonRecord,
  viewer: Viewer,
  connection: Pick<DiscoveryPerson, "connection" | "requestId">,
): DiscoveryPerson {
  const shared = sharedWith(person, viewer);
  const base = { profileId: person.id, username: person.username, ...connection };
  if (!shared) return { ...base, profileOpen: false, profilePicture: null };
  return {
    ...base,
    profileOpen: true,
    class: person.class,
    major: person.major,
    ...(shared.hidden.includes("age") ? {} : { age: person.age }),
    ...(shared.hidden.includes("bio") ? {} : { bio: person.bio }),
    profilePicture: profilePhotoUrl(person.id, person.profile_picture),
  };
}

/**
 * Matches bios only where this viewer is allowed to read them, so searching
 * can't reveal a hidden bio.
 */
export function sharedBioMatches(pattern: string, viewer: Viewer) {
  const friendIds = [...viewer.friendProfileIds];
  return (eb: ExpressionBuilder<Database, "profiles" | "users">) =>
    eb.and([
      eb("profiles.bio", "ilike", pattern),
      eb("profiles.show_bio", "=", true),
      eb.or([
        eb("profiles.visibility", "=", "campus"),
        ...(friendIds.length
          ? [eb.and([eb("profiles.visibility", "=", "friends"), eb("profiles.id", "in", friendIds)])]
          : []),
      ]),
    ]);
}
