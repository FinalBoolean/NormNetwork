import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../../../db/types.js";
import { HttpError } from "../../../middleware/errors.js";
import { orderedPair } from "../friends/queries.js";
import { PHOTO_URL } from "../profile/photo.js";
import { sharedWith, type PrivacySettings, type Viewer } from "../profile/privacy.js";
import { timeAgo } from "../threads/queries.js";
import { matchedProfileIds } from "../finder/dating/queries.js";
import {
  MESSAGE_BODY_MAX,
  MESSAGES_PAGE_SIZE,
  messagesHref,
  type ConversationData,
  type ConversationSummary,
  type DirectMessage,
  type MessagePerson,
  type MessagesInboxData,
} from "./messages.js";

type Db = Kysely<Database>;
type Errors = Record<string, string>;

/** The other student, presented for the viewer, plus whether they paused their profile. */
export type PersonRow = MessagePerson & { paused: boolean };

const CANNOT_SEND = {
  viewerPaused: "Resume your profile to send messages.",
  otherPaused: "This student has paused their profile.",
  notFriends: "You can only message friends and dating matches.",
} as const;

// ---------- Validation ----------

export function validateMessage(body: unknown): { values: { body: string }; errors: Record<string, string> } {
  const input = body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
  const errors: Errors = {};
  const raw = typeof input.body === "string" ? input.body : "";
  // Normalize Windows line endings and count code points (not UTF-16 units),
  // so the length matches what the database's char_length counts.
  const value = raw.replace(/\r\n?/g, "\n").trim();
  if (!value) errors.body = "Write a message.";
  else if ([...value].length > MESSAGE_BODY_MAX)
    errors.body = `Keep messages under ${MESSAGE_BODY_MAX} characters.`;
  return { values: { body: value }, errors };
}

// ---------- Presenting ----------

const PERSON_COLUMNS = [
  "profiles.id",
  "profiles.user_id",
  "profiles.profile_picture",
  "profiles.visibility",
  "profiles.show_age",
  "profiles.show_gender",
  "profiles.show_bio",
  "profiles.paused",
  "users.username",
] as const;

type PersonRecord = PrivacySettings & { username: string; profile_picture: string | null };

function people(db: Db) {
  return db
    .selectFrom("profiles")
    .innerJoin("users", "users.id", "profiles.user_id")
    .select(PERSON_COLUMNS);
}

/**
 * Messages always show the other student's username, because they're talking
 * to the viewer. The profile link and photo follow their privacy settings,
 * exactly like thread authors.
 */
function presentPerson(row: PersonRecord, viewer: Viewer): PersonRow {
  const canOpen = sharedWith(row, viewer) !== null;
  const href = `/users/${encodeURIComponent(row.username)}`;
  return {
    profileId: row.id,
    username: row.username,
    profileHref: canOpen ? href : null,
    // Only photos uploaded here: external image URLs would let other sites see who reads messages.
    photo: canOpen && row.profile_picture === PHOTO_URL ? `${href}/photo` : null,
    paused: row.paused,
  };
}

const toPerson = ({ paused: _paused, ...person }: PersonRow): MessagePerson => person;

function presentMessage(
  row: { id: number; body: string; sender_id: number; created_at: Date | string },
  viewerProfileId: number,
  now = new Date(),
): DirectMessage {
  return {
    id: row.id,
    body: row.body,
    fromMe: row.sender_id === viewerProfileId,
    createdAt: new Date(row.created_at).toISOString(),
    ago: timeAgo(row.created_at, now),
  };
}

// ---------- Reading ----------

async function friendIds(db: Db, profileId: number) {
  const rows = await db
    .selectFrom("friends")
    .select(["profile_a_id", "profile_b_id"])
    .where((eb) => eb.or([eb("profile_a_id", "=", profileId), eb("profile_b_id", "=", profileId)]))
    .execute();
  return new Set(rows.map((row) => (row.profile_a_id === profileId ? row.profile_b_id : row.profile_a_id)));
}

/**
 * The viewer's own profile (for privacy checks and pausing), their friends,
 * and everyone they may message: friends plus dating matches. Matches are
 * kept out of `viewer.friendProfileIds`, so they don't unlock friends-only
 * profile details.
 */
async function viewerOf(db: Db, profileId: number) {
  const [own, friends, matches] = await Promise.all([
    db.selectFrom("profiles").select(["user_id", "paused"]).where("id", "=", profileId).executeTakeFirst(),
    friendIds(db, profileId),
    matchedProfileIds(db, profileId),
  ]);
  const viewer: Viewer = { userId: own?.user_id ?? -1, friendProfileIds: friends };
  return { viewer, paused: own?.paused ?? false, matches, contacts: new Set([...friends, ...matches]) };
}

/** True when the two profiles are friends or a dating match. */
async function canMessage(db: Db, profileId: number, otherProfileId: number) {
  const [a, b] = orderedPair(profileId, otherProfileId);
  const friend = await db
    .selectFrom("friends")
    .select("profile_a_id")
    .where("profile_a_id", "=", a)
    .where("profile_b_id", "=", b)
    .executeTakeFirst();
  return Boolean(friend) || (await matchedProfileIds(db, profileId)).has(otherProfileId);
}

function sendStatus(viewerPaused: boolean, other: { profileId: number; paused: boolean }, contacts: ReadonlySet<number>) {
  if (viewerPaused) return { canSend: false, reason: CANNOT_SEND.viewerPaused };
  // Friendship or a match first: only they may learn that a profile is paused.
  if (!contacts.has(other.profileId)) return { canSend: false, reason: CANNOT_SEND.notFriends };
  if (other.paused) return { canSend: false, reason: CANNOT_SEND.otherPaused };
  return { canSend: true, reason: null };
}

/** Unread messages from the other student, per conversation the viewer is in. */
function unreadByConversation(db: Db, profileId: number) {
  return db
    .selectFrom("messages")
    .innerJoin("conversations", "conversations.id", "messages.conversation_id")
    .select(["messages.conversation_id", (eb) => eb.fn.countAll<string | number>().as("count")])
    .where((eb) =>
      eb.or([
        eb.and([
          eb("conversations.profile_a_id", "=", profileId),
          eb("messages.sender_id", "=", eb.ref("conversations.profile_b_id")),
          eb("messages.id", ">", eb.ref("conversations.profile_a_last_read")),
        ]),
        eb.and([
          eb("conversations.profile_b_id", "=", profileId),
          eb("messages.sender_id", "=", eb.ref("conversations.profile_a_id")),
          eb("messages.id", ">", eb.ref("conversations.profile_b_last_read")),
        ]),
      ]),
    )
    .groupBy("messages.conversation_id")
    .execute();
}

export async function listConversations(db: Db, profileId: number): Promise<MessagesInboxData> {
  const [{ viewer, paused, matches, contacts }, conversations] = await Promise.all([
    viewerOf(db, profileId),
    db
      .selectFrom("conversations")
      .select(["id", "profile_a_id", "profile_b_id"])
      .where((eb) => eb.or([eb("profile_a_id", "=", profileId), eb("profile_b_id", "=", profileId)]))
      .orderBy("last_message_at", "desc")
      .orderBy("id", "desc")
      .execute(),
  ]);
  const otherOf = (row: { profile_a_id: number; profile_b_id: number }) =>
    row.profile_a_id === profileId ? row.profile_b_id : row.profile_a_id;
  const conversationIds = conversations.map((row) => row.id);
  const talkedTo = new Set(conversations.map(otherOf));
  const personIds = [...new Set([...talkedTo, ...contacts])];

  const [personRows, lastRows, unreadRows] = await Promise.all([
    personIds.length ? people(db).where("profiles.id", "in", personIds).execute() : Promise.resolve([]),
    conversationIds.length
      ? db
          .selectFrom("messages")
          .distinctOn("conversation_id")
          .select(["id", "conversation_id", "sender_id", "body", "created_at"])
          .where("conversation_id", "in", conversationIds)
          .orderBy("conversation_id")
          .orderBy("id", "desc")
          .execute()
      : Promise.resolve([]),
    conversationIds.length ? unreadByConversation(db, profileId) : Promise.resolve([]),
  ]);

  const persons = new Map(personRows.map((row) => [row.id, presentPerson(row, viewer)]));
  const lastMessages = new Map(lastRows.map((row) => [row.conversation_id, row]));
  const unread = new Map(unreadRows.map((row) => [row.conversation_id, Number(row.count)]));
  const now = new Date();

  const summaries: ConversationSummary[] = [];
  for (const row of conversations) {
    const person = persons.get(otherOf(row));
    // Deleted profiles cascade away their conversations; skip a row that raced it.
    if (!person) continue;
    const last = lastMessages.get(row.id);
    summaries.push({
      id: row.id,
      with: toPerson(person),
      lastMessage: last ? presentMessage(last, profileId, now) : null,
      unread: unread.get(row.id) ?? 0,
      canSend: sendStatus(paused, person, contacts).canSend,
    });
  }

  const notYetMessaged = (ids: Iterable<number>) =>
    [...ids]
      .filter((id) => !talkedTo.has(id))
      .map((id) => persons.get(id))
      .filter((person): person is PersonRow => !!person && !person.paused)
      .sort((a, b) => a.username.localeCompare(b.username) || a.profileId - b.profileId)
      .map(toPerson);

  return {
    hasProfile: true,
    conversations: summaries,
    friends: notYetMessaged(viewer.friendProfileIds),
    // Friends who are also matches are listed once, as friends.
    matches: notYetMessaged([...matches].filter((id) => !viewer.friendProfileIds.has(id))),
    totalUnread: summaries.reduce((sum, summary) => sum + summary.unread, 0),
  };
}

/** The student with this username (any case), presented for the viewer. Null when missing or without a profile. */
export async function findPerson(db: Db, viewerProfileId: number, username: string): Promise<PersonRow | null> {
  const [row, { viewer }] = await Promise.all([
    people(db).where(sql<boolean>`lower(users.username) = ${username.toLowerCase()}`).executeTakeFirst(),
    viewerOf(db, viewerProfileId),
  ]);
  return row ? presentPerson(row, viewer) : null;
}

async function messagingStatus(
  db: Db,
  viewerProfileId: number,
  other: PersonRow,
): Promise<{ canSend: boolean; reason: string | null }> {
  const { paused, contacts } = await viewerOf(db, viewerProfileId);
  return sendStatus(paused, other, contacts);
}

function findConversation(db: Db, viewerProfileId: number, otherProfileId: number) {
  const [a, b] = orderedPair(viewerProfileId, otherProfileId);
  return db
    .selectFrom("conversations")
    .select(["id", "profile_a_id", "profile_b_id"])
    .where("profile_a_id", "=", a)
    .where("profile_b_id", "=", b)
    .executeTakeFirst();
}

/**
 * Whether the viewer may open a conversation page with this student. A
 * private or paused profile stays hidden from strangers, like /users does:
 * only friends, dating matches, and students who already share a
 * conversation see it.
 */
export async function canSee(db: Db, viewerProfileId: number, person: PersonRow): Promise<boolean> {
  if (person.profileHref !== null) return true;
  const [contact, conversation] = await Promise.all([
    canMessage(db, viewerProfileId, person.profileId),
    findConversation(db, viewerProfileId, person.profileId),
  ]);
  return Boolean(contact || conversation);
}

/** Raises the viewer's read marker to `messageId`; never moves it back. */
function markRead(db: Db, conversation: { id: number; profile_a_id: number }, viewerProfileId: number, messageId: number) {
  const query = db.updateTable("conversations").where("id", "=", conversation.id);
  return (conversation.profile_a_id === viewerProfileId
    ? query.set({ profile_a_last_read: sql<number>`greatest(profile_a_last_read, ${messageId})` })
    : query.set({ profile_b_last_read: sql<number>`greatest(profile_b_last_read, ${messageId})` })
  ).execute();
}

export async function getConversation(
  db: Db,
  viewerProfileId: number,
  other: PersonRow,
  options: { before?: number },
): Promise<ConversationData> {
  const [status, conversation] = await Promise.all([
    messagingStatus(db, viewerProfileId, other),
    findConversation(db, viewerProfileId, other.profileId),
  ]);
  const base = {
    with: toPerson(other),
    canSend: status.canSend,
    cannotSendReason: status.reason,
  };
  if (!conversation) return { ...base, conversationId: null, messages: [], olderHref: null };

  // The read marker comes first, so it never passes a message missing from the page shown.
  const newest = await db
    .selectFrom("messages")
    .select((eb) => eb.fn.max("id").as("id"))
    .where("conversation_id", "=", conversation.id)
    .executeTakeFirst();

  const before = options.before;
  let query = db
    .selectFrom("messages")
    .select(["id", "sender_id", "body", "created_at"])
    .where("conversation_id", "=", conversation.id);
  if (before !== undefined && Number.isSafeInteger(before) && before > 0) query = query.where("id", "<", before);
  const rows = await query.orderBy("id", "desc").limit(MESSAGES_PAGE_SIZE + 1).execute();
  const page = rows.slice(0, MESSAGES_PAGE_SIZE).reverse();

  // Opening the conversation reads everything in it, even from an older page.
  if (newest?.id != null) await markRead(db, conversation, viewerProfileId, Number(newest.id));

  const now = new Date();
  return {
    ...base,
    conversationId: conversation.id,
    messages: page.map((row) => presentMessage(row, viewerProfileId, now)),
    olderHref:
      rows.length > MESSAGES_PAGE_SIZE && page.length
        ? `${messagesHref(other.username)}?before=${page[0].id}`
        : null,
  };
}

// ---------- Writing ----------

/**
 * Locks both profiles in id order, like friend requests do, so a send can't
 * race an unfriend or a pause after its checks.
 */
async function lockProfiles(trx: Transaction<Database>, ownId: number, otherId: number) {
  const rows = await trx
    .selectFrom("profiles")
    .select(["id", "paused"])
    .where("id", "in", [ownId, otherId])
    .orderBy("id", "asc")
    .forUpdate()
    .execute();
  const own = rows.find((row) => row.id === ownId);
  const other = rows.find((row) => row.id === otherId);
  if (!own) throw new HttpError(409, "Create your profile before sending messages.");
  if (!other) throw new HttpError(404, "Student not found");
  return { own, other };
}

export async function sendMessage(
  db: Db,
  viewerProfileId: number,
  otherProfileId: number,
  body: string,
): Promise<DirectMessage> {
  if (viewerProfileId === otherProfileId) throw new HttpError(400, "You can't message yourself.");
  const row = await db.transaction().execute(async (trx) => {
    const { own, other } = await lockProfiles(trx, viewerProfileId, otherProfileId);
    if (own.paused) throw new HttpError(409, CANNOT_SEND.viewerPaused);
    const [a, b] = orderedPair(viewerProfileId, otherProfileId);
    if (!(await canMessage(trx, viewerProfileId, otherProfileId)))
      throw new HttpError(403, CANNOT_SEND.notFriends);
    // Checked after friendship or a match, so strangers can't tell a paused profile exists.
    if (other.paused) throw new HttpError(409, CANNOT_SEND.otherPaused);

    // One conversation per pair; the unique index settles two first messages at once.
    const conversation = await trx
      .insertInto("conversations")
      .values({ profile_a_id: a, profile_b_id: b, last_message_at: sql<Date>`now()` })
      .onConflict((oc) => oc.columns(["profile_a_id", "profile_b_id"]).doUpdateSet({ last_message_at: sql<Date>`now()` }))
      .returning("id")
      .executeTakeFirstOrThrow();

    const message = await trx
      .insertInto("messages")
      .values({ conversation_id: conversation.id, sender_id: viewerProfileId, body })
      .returning(["id", "sender_id", "body", "created_at"])
      .executeTakeFirstOrThrow();

    // The sender has read their own message. last_message_at was already set to
    // now() above, the same transaction timestamp as the message's created_at.
    const update = trx.updateTable("conversations").where("id", "=", conversation.id);
    await (a === viewerProfileId
      ? update.set({ profile_a_last_read: message.id })
      : update.set({ profile_b_last_read: message.id })
    ).execute();
    return message;
  });
  return presentMessage(row, viewerProfileId);
}

/** Deletes the viewer's own message in their conversation with the other student. False when there is no such message. */
export async function deleteMessage(
  db: Db,
  viewerProfileId: number,
  otherProfileId: number,
  messageId: number,
): Promise<boolean> {
  if (!Number.isSafeInteger(messageId) || messageId <= 0) return false;
  const [a, b] = orderedPair(viewerProfileId, otherProfileId);
  return db.transaction().execute(async (trx) => {
    // Lock the conversation first, so a send in flight finishes before the
    // recompute below reads the newest message.
    const conversation = await trx
      .selectFrom("conversations")
      .select("id")
      .where("profile_a_id", "=", a)
      .where("profile_b_id", "=", b)
      .forUpdate()
      .executeTakeFirst();
    if (!conversation) return false;
    const result = await trx
      .deleteFrom("messages")
      .where("id", "=", messageId)
      .where("conversation_id", "=", conversation.id)
      .where("sender_id", "=", viewerProfileId)
      .executeTakeFirst();
    if (Number(result.numDeletedRows) === 0) return false;
    // Keep the inbox order honest: activity is the newest message left.
    await trx
      .updateTable("conversations")
      .set({
        last_message_at: sql<Date>`coalesce((select max(created_at) from messages where conversation_id = ${conversation.id}), conversations.created_at)`,
      })
      .where("id", "=", conversation.id)
      .execute();
    return true;
  });
}
