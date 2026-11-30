import type { Request } from "express";
import type { ExpressionBuilder, Kysely } from "kysely";
import type { Database } from "../db/types.js";
import type { DiscoveryPerson } from "../src/discovery.js";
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

export function returnPath(value: unknown, fallback: string) {
  if (typeof value !== "string") return fallback;
  // Only these local pages may receive a form redirect, including search/page state.
  if (/^\/(discover|friends)(\?[^\r\n#\\]*)?$/.test(value)) return value;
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

export async function relationships(db: Kysely<Database>, profileId: number) {
  const friends = await db.selectFrom("friends").selectAll()
    .where((eb) => eb.or([eb("profile_a_id", "=", profileId), eb("profile_b_id", "=", profileId)]))
    .execute();
  const requests = await db.selectFrom("friend_request").selectAll()
    .where("status", "=", "pending")
    .where((eb) => eb.or([eb("sender_id", "=", profileId), eb("receiver_id", "=", profileId)]))
    .orderBy("id", "desc").execute();
  return { friends, requests };
}

type Relations = Awaited<ReturnType<typeof relationships>>;

export function connectionTo(
  otherId: number,
  profileId: number | undefined,
  relations: Relations = { friends: [], requests: [] },
): Pick<DiscoveryPerson, "connection" | "requestId"> {
  const friend = relations.friends.some((row) =>
    row.profile_a_id === otherId || row.profile_b_id === otherId);
  const request = relations.requests.find((row) =>
    row.sender_id === otherId || row.receiver_id === otherId);
  return {
    connection: friend ? "friends" : request ? request.sender_id === profileId ? "sent" : "incoming" : "none",
    requestId: !friend && request ? request.id : null,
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
