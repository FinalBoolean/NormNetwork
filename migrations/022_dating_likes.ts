import type { Kysely } from "kysely";
import { sql } from "kysely";

// Dating finder (/finder/dating): each like or pass one student gives another.
// Two likes in both directions are a match. Removing dating preferences
// removes every like, pass, and match the student was part of.
export async function up(db: Kysely<unknown>) {
  await db.schema
    .createTable("dating_likes")
    .addColumn("from_user_id", "integer", (col) =>
      col.references("dating_preferences.user_id").onDelete("cascade").notNull(),
    )
    .addColumn("to_user_id", "integer", (col) =>
      col.references("dating_preferences.user_id").onDelete("cascade").notNull(),
    )
    .addColumn("liked", "boolean", (col) => col.notNull())
    .addColumn("created_at", "timestamptz", (col) =>
      col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull(),
    )
    .addPrimaryKeyConstraint("dating_likes_pk", ["from_user_id", "to_user_id"])
    .addCheckConstraint("dating_likes_not_self", sql`from_user_id <> to_user_id`)
    .execute();
  await db.schema
    .createIndex("dating_likes_to_idx")
    .on("dating_likes")
    .columns(["to_user_id", "from_user_id"])
    .execute();
}

export async function down(db: Kysely<unknown>) {
  await db.schema.dropIndex("dating_likes_to_idx").ifExists().execute();
  await db.schema.dropTable("dating_likes").ifExists().execute();
}
