import { sql, type Kysely } from "kysely";
import type { Database } from "../db/types.js";
import { PHOTO_URL } from "./profile-photo.js";
import type {
  HiddenField,
  HiddenReason,
  ProfileVisibility,
  PublicProfile,
} from "../src/profile.js";

/** The columns that decide what other students may see of a profile. */
export interface PrivacySettings {
  id: number;
  user_id: number;
  visibility: string;
  show_age: boolean;
  show_gender: boolean;
  show_bio: boolean;
  paused: boolean;
}

export interface ProfileRecord extends PrivacySettings {
  username: string;
  profile_picture: string | null;
  bio: string | null;
  age: number;
  class: string;
  gender: string;
  major: string;
  pronouns?: string | null;
}

export interface Viewer {
  userId: number;
  friendProfileIds: ReadonlySet<number>;
}

function visibilityOf(value: string): ProfileVisibility {
  if (value === "campus" || value === "friends" || value === "private")
    return value;
  // An unexpected stored value stays hidden rather than becoming public.
  return "private";
}

function publicPhoto(profile: Pick<ProfileRecord, "username" | "profile_picture">) {
  const picture = profile.profile_picture;
  if (!picture) return null;
  if (picture === PHOTO_URL)
    return `/users/${encodeURIComponent(profile.username)}/photo`;
  try {
    const url = new URL(picture);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password
    )
      return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * What of a profile the viewer may see, or null when the profile is private
 * or paused for them. Every page that shows another student must go through
 * this. The owner always sees every field.
 */
export function sharedWith(
  profile: PrivacySettings,
  viewer: Viewer,
): { friendsOnly: boolean; hidden: HiddenField[] } | null {
  const isOwner = profile.user_id === viewer.userId;
  const visibility = visibilityOf(profile.visibility);
  if (!isOwner && (visibility === "private" || profile.paused)) return null;

  const friendsOnly =
    !isOwner && visibility === "friends" && !viewer.friendProfileIds.has(profile.id);
  const hidden: HiddenField[] = [];
  if (!isOwner && (friendsOnly || !profile.show_age)) hidden.push("age");
  if (!isOwner && (friendsOnly || !profile.show_gender)) hidden.push("gender");
  if (!isOwner && (friendsOnly || !profile.show_bio)) hidden.push("bio");
  return { friendsOnly, hidden };
}

/**
 * Profile another signed-in student is allowed to see.
 * Returns null when the profile is private to that student.
 */
export function presentProfile(
  profile: ProfileRecord,
  viewer: Viewer,
): PublicProfile | null {
  const shared = sharedWith(profile, viewer);
  if (!shared) return null;
  const { friendsOnly, hidden } = shared;

  const person: PublicProfile = {
    username: profile.username,
    major: profile.major,
    class: profile.class,
    profile_picture: publicPhoto(profile),
    hidden,
    friendsOnly,
  };
  if (!hidden.includes("age")) person.age = profile.age;
  if (!hidden.includes("gender")) person.gender = profile.gender;
  // Pronouns have no toggle of their own, so they are shared along with gender.
  if (!hidden.includes("gender") && profile.pronouns) person.pronouns = profile.pronouns;
  if (!hidden.includes("bio")) person.bio = profile.bio;
  return person;
}

const PROFILE_COLUMNS = [
  "profiles.id",
  "profiles.user_id",
  "profiles.profile_picture",
  "profiles.bio",
  "profiles.age",
  "profiles.class",
  "profiles.gender",
  "profiles.major",
  "profiles.pronouns",
  "profiles.visibility",
  "profiles.show_age",
  "profiles.show_gender",
  "profiles.show_bio",
  "profiles.paused",
  "users.username",
] as const;

function profileRecords(db: Kysely<Database>) {
  return db
    .selectFrom("profiles")
    .innerJoin("users", "users.id", "profiles.user_id")
    .select(PROFILE_COLUMNS);
}

export async function findProfileRecord(
  db: Kysely<Database>,
  username: string,
): Promise<ProfileRecord | undefined> {
  return profileRecords(db)
    .where(sql<boolean>`lower(users.username) = ${username.toLowerCase()}`)
    .executeTakeFirst();
}

export async function friendProfileIds(db: Kysely<Database>, userId: number) {
  const viewer = await db
    .selectFrom("profiles")
    .select("id")
    .where("user_id", "=", userId)
    .executeTakeFirst();
  const ids = new Set<number>();
  if (!viewer) return ids;
  const rows = await db
    .selectFrom("friends")
    .select(["profile_a_id", "profile_b_id"])
    .where((eb) =>
      eb.or([
        eb("profile_a_id", "=", viewer.id),
        eb("profile_b_id", "=", viewer.id),
      ]),
    )
    .execute();
  for (const row of rows) {
    ids.add(
      row.profile_a_id === viewer.id ? row.profile_b_id : row.profile_a_id,
    );
  }
  return ids;
}

export async function viewerFor(db: Kysely<Database>, userId: number): Promise<Viewer> {
  return { userId, friendProfileIds: await friendProfileIds(db, userId) };
}

/** Visibilities that let other students find a profile at all. */
export const LISTED_VISIBILITIES = ["campus", "friends"] as const;

/** Why nobody can find the student's own profile, or null when others can. */
export async function hiddenFromOthers(
  db: Kysely<Database>,
  userId: number,
): Promise<HiddenReason> {
  const own = await db
    .selectFrom("profiles")
    .select(["visibility", "paused"])
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!own) return null;
  if (own.paused) return "paused";
  return visibilityOf(own.visibility) === "private" ? "private" : null;
}

/** The viewer may read this bio: shared by the owner, and the profile isn't limited to friends they aren't. */
export function bioSharedWith(profile: PrivacySettings, viewer: Viewer) {
  const shared = sharedWith(profile, viewer);
  return !!shared && !shared.hidden.includes("bio");
}

/** Other students' profiles the viewer may open, already filtered by privacy. */
export async function visibleProfiles(
  db: Kysely<Database>,
  userId: number,
  limit: number,
) {
  const rows = await profileRecords(db)
    .where("profiles.user_id", "!=", userId)
    .where("profiles.visibility", "in", LISTED_VISIBILITIES)
    .where("profiles.paused", "=", false)
    .orderBy("profiles.id", "asc")
    .limit(limit)
    .execute();
  const viewer = await viewerFor(db, userId);
  return rows
    .map((row) => presentProfile(row, viewer))
    .filter((person): person is PublicProfile => person !== null);
}
