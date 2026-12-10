import type { Kysely } from "kysely";
import { sql } from "kysely";
import type { Database } from "../../../db/types.js";
import { orderedPair } from "../friends/queries.js";
import { PERSON_COLUMNS, type PersonRecord } from "../discover/discovery-helpers.js";
import { decryptMessage, encryptMessage } from "./encryption.js";
import { CONVERSATION_LIMIT, MESSAGE_MAX, type ChatMessage } from "./messages.js";

/** Another student's profile, found by username, with the columns needed to show them. */
export function findPerson(db: Kysely<Database>, username: string) {
  return db
    .selectFrom("profiles")
    .innerJoin("users", "users.id", "profiles.user_id")
    .select(["profiles.id", ...PERSON_COLUMNS])
    .where(sql<boolean>`lower(users.username) = ${username.toLowerCase()}`)
    .executeTakeFirst() as Promise<PersonRecord | undefined>;
}

export async function areFriends(db: Kysely<Database>, profileId: number, otherId: number) {
  const [a, b] = orderedPair(profileId, otherId);
  const row = await db
    .selectFrom("friends")
    .select("profile_a_id")
    .where("profile_a_id", "=", a)
    .where("profile_b_id", "=", b)
    .executeTakeFirst();
  return !!row;
}

/** Checks a message from a form or JSON body. */
export function validateMessage(body: unknown) {
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>).body : undefined;
  const text = typeof raw === "string" ? raw.replace(/\r\n/g, "\n").trim() : "";
  const errors: Record<string, string> = {};
  if (!text) errors.body = "Write a message first.";
  else if (text.length > MESSAGE_MAX)
    errors.body = `Keep messages under ${MESSAGE_MAX.toLocaleString("en-US")} characters.`;
  return { text, errors };
}

/** Encrypts a message and saves it. The text itself never reaches the database. */
export async function saveMessage(
  db: Kysely<Database>,
  key: Buffer,
  senderId: number,
  receiverId: number,
  text: string,
) {
  const encrypted = encryptMessage(key, text, { senderId, receiverId });
  return db
    .insertInto("messages")
    .values({ sender_id: senderId, receiver_id: receiverId, ...encrypted })
    .returning(["id", "created_at"])
    .executeTakeFirstOrThrow();
}

const CAMPUS_TIME = "America/New_York";

/** "3:05 PM" today, "Dec 9, 3:05 PM" this year, then with the year, all in campus time. */
export function sentLabel(value: Date | string, now = new Date()) {
  const date = new Date(value);
  const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: CAMPUS_TIME });
  const year = (d: Date) => d.toLocaleDateString("en-US", { year: "numeric", timeZone: CAMPUS_TIME });
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: CAMPUS_TIME });
  if (day(date) === day(now)) return time;
  const when = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(year(date) === year(now) ? {} : { year: "numeric" }),
    timeZone: CAMPUS_TIME,
  });
  return `${when}, ${time}`;
}

/**
 * The most recent messages between two profiles, oldest first, decrypted.
 * A message that fails to decrypt (its bytes were changed, or the key is
 * wrong) is shown as unreadable instead of breaking the whole page.
 */
export async function loadConversation(
  db: Kysely<Database>,
  key: Buffer,
  viewerId: number,
  friendId: number,
  now = new Date(),
): Promise<{ messages: ChatMessage[]; hasOlder: boolean }> {
  const rows = await db
    .selectFrom("messages")
    .selectAll()
    .where((eb) =>
      eb.or([
        eb.and([eb("sender_id", "=", viewerId), eb("receiver_id", "=", friendId)]),
        eb.and([eb("sender_id", "=", friendId), eb("receiver_id", "=", viewerId)]),
      ]),
    )
    .orderBy("id", "desc")
    .limit(CONVERSATION_LIMIT + 1)
    .execute();
  const hasOlder = rows.length > CONVERSATION_LIMIT;
  const messages = rows
    .slice(0, CONVERSATION_LIMIT)
    .reverse()
    .map((row): ChatMessage => {
      let body: string | null;
      try {
        body = decryptMessage(key, row, { senderId: row.sender_id, receiverId: row.receiver_id });
      } catch {
        console.error(`Message ${row.id} could not be decrypted.`);
        body = null;
      }
      const sentAt = new Date(row.created_at);
      return {
        id: row.id,
        mine: row.sender_id === viewerId,
        body,
        sentAt: sentAt.toISOString(),
        sentLabel: sentLabel(sentAt, now),
      };
    });
  return { messages, hasOlder };
}
