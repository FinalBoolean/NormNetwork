import type { Kysely } from "kysely";
import { sql } from "kysely";

// Sprint 5: private messages between friends. The text of a message is never
// stored: only its AES-256-GCM ciphertext, the random IV used to encrypt it,
// and the authentication tag that detects tampering.
// See src/features/messages/encryption.ts.
export async function up(db: Kysely<unknown>) {
  await db.schema
    .createTable("messages")
    .addColumn("id", "serial", (col) => col.primaryKey())
    .addColumn("sender_id", "integer", (col) =>
      col.references("profiles.id").onDelete("cascade").notNull(),
    )
    .addColumn("receiver_id", "integer", (col) =>
      col.references("profiles.id").onDelete("cascade").notNull(),
    )
    .addColumn("iv", "bytea", (col) => col.notNull())
    .addColumn("auth_tag", "bytea", (col) => col.notNull())
    .addColumn("ciphertext", "bytea", (col) => col.notNull())
    .addColumn("created_at", "timestamptz", (col) =>
      col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull(),
    )
    .addCheckConstraint("messages_not_to_self", sql`sender_id <> receiver_id`)
    .addCheckConstraint("messages_iv_length", sql`octet_length(iv) = 12`)
    .addCheckConstraint("messages_auth_tag_length", sql`octet_length(auth_tag) = 16`)
    .execute();

  // A conversation is read newest first, in both directions between two profiles.
  await db.schema
    .createIndex("messages_conversation_idx")
    .on("messages")
    .columns(["sender_id", "receiver_id", "id"])
    .execute();
  // Deleting a profile removes the messages sent to it too.
  await db.schema
    .createIndex("messages_receiver_id_idx")
    .on("messages")
    .column("receiver_id")
    .execute();
}

export async function down(db: Kysely<unknown>) {
  await db.schema.dropTable("messages").ifExists().execute();
}
