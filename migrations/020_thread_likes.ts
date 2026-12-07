import type { Kysely } from "kysely";
import { sql } from "kysely";

// Public Threads go live: likes, the fixed category list, length limits that
// match the form, and indexes for the thread list and each thread's replies.
// Nothing wrote to threads before this sprint, so the checks validate cleanly.
export async function up(db: Kysely<unknown>) {
  await db.schema
    .createTable("thread_likes")
    .addColumn("thread_id", "integer", (col) =>
      col.references("threads.id").onDelete("cascade").notNull(),
    )
    .addColumn("profile_id", "integer", (col) =>
      col.references("profiles.id").onDelete("cascade").notNull(),
    )
    .addColumn("created_at", "timestamptz", (col) =>
      col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull(),
    )
    .addPrimaryKeyConstraint("thread_likes_pk", ["thread_id", "profile_id"])
    .execute();

  // Any older free-text categories fall back to General instead of failing the check.
  await sql`
    UPDATE threads SET category = 'general'
    WHERE category NOT IN ('study', 'gaming', 'friends', 'general')
  `.execute(db);
  await sql`
    ALTER TABLE threads
      ADD CONSTRAINT threads_category_check
        CHECK (category IN ('study', 'gaming', 'friends', 'general')),
      ADD CONSTRAINT threads_title_check
        CHECK (char_length(btrim(title)) BETWEEN 1 AND 100),
      ADD CONSTRAINT threads_body_check
        CHECK (char_length(btrim(body)) BETWEEN 1 AND 5000)
  `.execute(db);
  await sql`
    ALTER TABLE threads_reply
      ADD CONSTRAINT threads_reply_body_check
        CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000)
  `.execute(db);

  await db.schema
    .createIndex("threads_created_idx")
    .on("threads")
    .columns(["created_at desc", "id desc"])
    .execute();
  await db.schema
    .createIndex("threads_category_created_idx")
    .on("threads")
    .columns(["category", "created_at desc", "id desc"])
    .execute();
  await db.schema
    .createIndex("threads_profile_idx")
    .on("threads")
    .column("profile_id")
    .execute();
  await db.schema
    .createIndex("threads_reply_thread_idx")
    .on("threads_reply")
    .columns(["thread_id", "created_at", "id"])
    .execute();
  await db.schema
    .createIndex("threads_reply_profile_idx")
    .on("threads_reply")
    .column("profile_id")
    .execute();
  await db.schema
    .createIndex("thread_likes_profile_idx")
    .on("thread_likes")
    .column("profile_id")
    .execute();
}

export async function down(db: Kysely<unknown>) {
  for (const index of [
    "threads_reply_profile_idx",
    "threads_reply_thread_idx",
    "threads_profile_idx",
    "threads_category_created_idx",
    "threads_created_idx",
  ])
    await db.schema.dropIndex(index).ifExists().execute();
  await sql`
    ALTER TABLE threads_reply DROP CONSTRAINT IF EXISTS threads_reply_body_check
  `.execute(db);
  await sql`
    ALTER TABLE threads
      DROP CONSTRAINT IF EXISTS threads_body_check,
      DROP CONSTRAINT IF EXISTS threads_title_check,
      DROP CONSTRAINT IF EXISTS threads_category_check
  `.execute(db);
  await db.schema.dropTable("thread_likes").ifExists().execute();
}
