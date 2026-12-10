import type { Kysely } from "kysely";
import { sql } from "kysely";

// Direct messages between friends. One conversation per pair of profiles,
// stored as an ordered pair (a < b) like friends. Each side keeps the highest
// message id it has read, so unread counts need no per-message state.
// Deleting a profile removes its conversations and every message in them.
export async function up(db: Kysely<unknown>) {
  await db.schema
    .createTable("conversations")
    .addColumn("id", "serial", (col) => col.primaryKey())
    .addColumn("profile_a_id", "integer", (col) =>
      col.references("profiles.id").onDelete("cascade").notNull(),
    )
    .addColumn("profile_b_id", "integer", (col) =>
      col.references("profiles.id").onDelete("cascade").notNull(),
    )
    .addColumn("profile_a_last_read", "integer", (col) =>
      col.defaultTo(0).notNull(),
    )
    .addColumn("profile_b_last_read", "integer", (col) =>
      col.defaultTo(0).notNull(),
    )
    .addColumn("created_at", "timestamptz", (col) =>
      col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull(),
    )
    .addColumn("last_message_at", "timestamptz", (col) =>
      col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull(),
    )
    .addUniqueConstraint("conversations_pair_unique", [
      "profile_a_id",
      "profile_b_id",
    ])
    .addCheckConstraint(
      "conversations_pair_order_check",
      sql`profile_a_id < profile_b_id`,
    )
    .execute();

  await db.schema
    .createTable("messages")
    .addColumn("id", "serial", (col) => col.primaryKey())
    .addColumn("conversation_id", "integer", (col) =>
      col.references("conversations.id").onDelete("cascade").notNull(),
    )
    .addColumn("sender_id", "integer", (col) =>
      col.references("profiles.id").onDelete("cascade").notNull(),
    )
    .addColumn("body", "text", (col) => col.notNull())
    .addColumn("created_at", "timestamptz", (col) =>
      col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull(),
    )
    .addCheckConstraint(
      "messages_body_check",
      sql`char_length(btrim(body)) BETWEEN 1 AND 2000`,
    )
    .execute();

  // Paging a conversation newest-first, and finding a sender's messages.
  await db.schema
    .createIndex("messages_conversation_idx")
    .on("messages")
    .columns(["conversation_id", "id desc"])
    .execute();
  await db.schema
    .createIndex("messages_sender_idx")
    .on("messages")
    .column("sender_id")
    .execute();
  // The inbox: a student's conversations, most recent first, from either side.
  await db.schema
    .createIndex("conversations_profile_a_idx")
    .on("conversations")
    .columns(["profile_a_id", "last_message_at desc"])
    .execute();
  await db.schema
    .createIndex("conversations_profile_b_idx")
    .on("conversations")
    .columns(["profile_b_id", "last_message_at desc"])
    .execute();
}

export async function down(db: Kysely<unknown>) {
  // Dropping the tables drops their indexes and constraints too.
  await db.schema.dropTable("messages").ifExists().execute();
  await db.schema.dropTable("conversations").ifExists().execute();
}
