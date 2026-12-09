import type { Kysely } from "kysely";

// Optional program concentration. Blank when a major has none.
export async function up(db: Kysely<unknown>) {
  await db.schema
    .alterTable("profiles")
    .addColumn("concentration", "varchar(80)")
    .execute();
}

export async function down(db: Kysely<unknown>) {
  await db.schema.alterTable("profiles").dropColumn("concentration").execute();
}
