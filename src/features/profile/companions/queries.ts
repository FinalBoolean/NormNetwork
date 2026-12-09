import type { Kysely } from "kysely";
import type { Database } from "../../../../db/types.js";
import { COMPANION_TYPES, type CompanionType } from "./companions.js";

type Db = Kysely<Database>;

export const sortCompanionTypes = (types: string[]): CompanionType[] =>
  COMPANION_TYPES.filter((type) => types.includes(type));

export async function companionTypesFor(db: Db, userId: number) {
  const rows = await db
    .selectFrom("companion_types")
    .select("type")
    .where("user_id", "=", userId)
    .execute();
  return sortCompanionTypes(rows.map((row) => row.type));
}

/** Everything the profile page shows about what a student is looking for. */
export async function companionData(db: Db, userId: number) {
  const [companionTypes, friendProfile, studyProfile, gamingProfile, datingPreferences] =
    await Promise.all([
      companionTypesFor(db, userId),
      db
        .selectFrom("friend_finder")
        .selectAll()
        .where("user_id", "=", userId)
        .executeTakeFirst(),
      db
        .selectFrom("study_finder")
        .selectAll()
        .where("user_id", "=", userId)
        .executeTakeFirst(),
      db
        .selectFrom("gaming_finder")
        .selectAll()
        .where("user_id", "=", userId)
        .executeTakeFirst(),
      db
        .selectFrom("dating_preferences")
        .selectAll()
        .where("user_id", "=", userId)
        .executeTakeFirst(),
    ]);
  return {
    companionTypes,
    friendProfile: friendProfile ?? null,
    studyProfile: studyProfile ?? null,
    gamingProfile: gamingProfile ?? null,
    datingPreferences: datingPreferences ?? null,
  };
}

/** Turns dating off and deletes dating preferences, e.g. when age drops below 18. */
export async function clearDating(db: Db, userId: number) {
  await db
    .deleteFrom("dating_preferences")
    .where("user_id", "=", userId)
    .execute();
  await db
    .deleteFrom("companion_types")
    .where("user_id", "=", userId)
    .where("type", "=", "dating")
    .execute();
}
