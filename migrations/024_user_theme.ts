import type { Kysely } from "kysely";
import { sql } from "kysely";

// Theme setting on the profile page: follow the device, or always light or dark.
// Stored on users (not profiles) so it survives deleting and remaking a profile.
export async function up(db: Kysely<unknown>) {
  await db.schema
    .alterTable("users")
    .addColumn("theme", "text", (col) => col.notNull().defaultTo("system"))
    .execute();
  await sql`
    ALTER TABLE users
      ADD CONSTRAINT users_theme_check CHECK (theme IN ('system', 'light', 'dark'))
  `.execute(db);
}

export async function down(db: Kysely<unknown>) {
  await db.schema.alterTable("users").dropColumn("theme").execute();
}
