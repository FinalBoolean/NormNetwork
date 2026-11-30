import type { Kysely } from "kysely";

// Sprint 4: add an optional pronouns field to profiles.
export async function up(db: Kysely<unknown>) {
  await db.schema
    .alterTable("profiles")
    .addColumn("pronouns", "varchar(30)")
    .execute();
}

export async function down(db: Kysely<unknown>) {
  await db.schema.alterTable("profiles").dropColumn("pronouns").execute();
}
