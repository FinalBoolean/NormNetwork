import type { Kysely } from "kysely";
import { sql } from "kysely";

// Friend profile (/profile/friends): interests plus places a student likes to
// hang out. preferred_gender was never asked for anywhere, so it becomes optional.
export async function up(db: Kysely<unknown>) {
  await db.schema
    .alterTable("friend_finder")
    .addColumn("hangouts", "text")
    .execute();
  await db.schema
    .alterTable("friend_finder")
    .alterColumn("preferred_gender", (col) => col.dropNotNull())
    .execute();
}

export async function down(db: Kysely<unknown>) {
  await sql`UPDATE friend_finder SET preferred_gender = 'Any' WHERE preferred_gender IS NULL`.execute(db);
  await db.schema
    .alterTable("friend_finder")
    .alterColumn("preferred_gender", (col) => col.setNotNull())
    .execute();
  await db.schema.alterTable("friend_finder").dropColumn("hangouts").execute();
}
