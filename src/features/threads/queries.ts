import { sql, type ExpressionBuilder, type Kysely } from "kysely";
import type { Database } from "../../../db/types.js";
import {
  REPLY_BODY_MAX,
  THREAD_BODY_MAX,
  THREAD_CATEGORIES,
  THREAD_CATEGORY_LABELS,
  THREAD_PREVIEW_LENGTH,
  THREAD_TITLE_MAX,
  THREADS_PAGE_SIZE,
  isThreadCategory,
  type ThreadAuthor,
  type ThreadCategory,
  type ThreadDetailData,
  type ThreadListData,
  type ThreadReply,
  type ThreadSummary,
} from "./threads.js";
import { PHOTO_URL } from "../profile/photo.js";
import {
  sharedWith,
  viewerFor,
  type PrivacySettings,
  type Viewer,
} from "../profile/privacy.js";

type Db = Kysely<Database>;
type Errors = Record<string, string>;

// ---------- Validation ----------

function text(raw: unknown, max: number, errors: Errors, field: string, empty: string) {
  if (typeof raw !== "string" || !raw.trim()) {
    errors[field] = empty;
    return "";
  }
  // Normalize Windows line endings so the length matches what the database counts.
  const value = raw.replace(/\r\n?/g, "\n").trim();
  if (value.length > max) errors[field] = `Use at most ${max} characters.`;
  return value;
}

const asBody = (body: unknown) =>
  body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};

export function validateThread(body: unknown) {
  const input = asBody(body);
  const errors: Errors = {};
  const rawCategory = typeof input.category === "string" ? input.category.trim().toLowerCase() : "";
  const category = isThreadCategory(rawCategory) ? rawCategory : null;
  if (!category)
    errors.category = `Choose a category: ${THREAD_CATEGORIES.map((c) => THREAD_CATEGORY_LABELS[c]).join(", ")}.`;
  const title = text(input.title, THREAD_TITLE_MAX, errors, "title", "Give your thread a title.");
  const threadBody = text(input.body, THREAD_BODY_MAX, errors, "body", "Write something for people to reply to.");
  return {
    values: { category: category ?? "general", title, body: threadBody } as {
      category: ThreadCategory;
      title: string;
      body: string;
    },
    errors,
  };
}

export function validateReply(body: unknown) {
  const errors: Errors = {};
  const value = text(asBody(body).body, REPLY_BODY_MAX, errors, "body", "Write a reply first.");
  return { values: { body: value }, errors };
}

// ---------- Presenting ----------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5m ago", "3h ago", "2d ago", then a date in campus time. */
export function timeAgo(value: Date | string, now = new Date()) {
  const date = new Date(value);
  const elapsed = now.getTime() - date.getTime();
  if (elapsed < MINUTE) return "just now";
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m ago`;
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h ago`;
  if (elapsed < 7 * DAY) return `${Math.floor(elapsed / DAY)}d ago`;
  const sameYear =
    date.toLocaleDateString("en-US", { year: "numeric", timeZone: "America/New_York" }) ===
    now.toLocaleDateString("en-US", { year: "numeric", timeZone: "America/New_York" });
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "America/New_York",
  });
}

type AuthorRow = {
  author_profile_id: number;
  author_user_id: number;
  author_username: string;
  author_picture: string | null;
  author_visibility: string;
  author_show_age: boolean;
  author_show_gender: boolean;
  author_show_bio: boolean;
  author_paused: boolean;
};

/**
 * Posts always show the author's username, because posting is public. The
 * profile link and photo follow the author's privacy settings, like everywhere else.
 */
function presentAuthor(row: AuthorRow, viewer: Viewer): ThreadAuthor {
  const settings: PrivacySettings = {
    id: row.author_profile_id,
    user_id: row.author_user_id,
    visibility: row.author_visibility,
    show_age: row.author_show_age,
    show_gender: row.author_show_gender,
    show_bio: row.author_show_bio,
    paused: row.author_paused,
  };
  const canOpen = sharedWith(settings, viewer) !== null;
  const href = `/users/${encodeURIComponent(row.author_username)}`;
  return {
    username: row.author_username,
    href: canOpen ? href : null,
    // Only photos uploaded here, like the finders: a thread list full of
    // external image URLs would let other sites see who reads it.
    photo: canOpen && row.author_picture === PHOTO_URL ? `${href}/photo` : null,
  };
}

const authorColumns = [
  "profiles.id as author_profile_id",
  "profiles.user_id as author_user_id",
  "users.username as author_username",
  "profiles.profile_picture as author_picture",
  "profiles.visibility as author_visibility",
  "profiles.show_age as author_show_age",
  "profiles.show_gender as author_show_gender",
  "profiles.show_bio as author_show_bio",
  "profiles.paused as author_paused",
] as const;

function threadQuery(db: Db, viewerProfileId: number | null) {
  return db
    .selectFrom("threads")
    .innerJoin("profiles", "profiles.id", "threads.profile_id")
    .innerJoin("users", "users.id", "profiles.user_id")
    .select([
      "threads.id",
      "threads.category",
      "threads.title",
      "threads.body",
      "threads.created_at",
      "threads.updated_at",
      ...authorColumns,
    ])
    .select((eb: ExpressionBuilder<Database, "threads">) => [
      eb
        .selectFrom("threads_reply")
        .select(eb.fn.countAll<string | number>().as("count"))
        .whereRef("threads_reply.thread_id", "=", "threads.id")
        .as("reply_count"),
      eb
        .selectFrom("thread_likes")
        .select(eb.fn.countAll<string | number>().as("count"))
        .whereRef("thread_likes.thread_id", "=", "threads.id")
        .as("like_count"),
      eb
        .exists(
          eb
            .selectFrom("thread_likes")
            .select(sql`1`.as("one"))
            .whereRef("thread_likes.thread_id", "=", "threads.id")
            .where("thread_likes.profile_id", "=", viewerProfileId ?? -1),
        )
        .as("liked_by_me"),
    ]);
}

type ThreadRow = Awaited<ReturnType<ReturnType<typeof threadQuery>["execute"]>>[number];

function presentThread(
  row: ThreadRow,
  viewer: Viewer,
  viewerProfileId: number | null,
  { preview }: { preview: boolean },
  now = new Date(),
): ThreadSummary {
  const truncated = preview && row.body.length > THREAD_PREVIEW_LENGTH;
  const created = new Date(row.created_at);
  return {
    id: row.id,
    category: isThreadCategory(row.category) ? row.category : "general",
    title: row.title,
    body: truncated ? `${row.body.slice(0, THREAD_PREVIEW_LENGTH).trimEnd()}…` : row.body,
    truncated,
    author: presentAuthor(row, viewer),
    createdAt: created.toISOString(),
    createdLabel: timeAgo(created, now),
    edited: new Date(row.updated_at).getTime() - created.getTime() > MINUTE,
    replyCount: Number(row.reply_count ?? 0),
    likeCount: Number(row.like_count ?? 0),
    likedByMe: Boolean(row.liked_by_me),
    mine: viewerProfileId !== null && row.author_profile_id === viewerProfileId,
  };
}

// ---------- Reading ----------

async function viewerProfileId(db: Db, userId: number) {
  const row = await db
    .selectFrom("profiles")
    .select("id")
    .where("user_id", "=", userId)
    .executeTakeFirst();
  return row?.id ?? null;
}

export async function categoryCounts(db: Db) {
  const rows = await db
    .selectFrom("threads")
    .select(["category", (eb) => eb.fn.countAll<string | number>().as("count")])
    .groupBy("category")
    .execute();
  const counts = { all: 0, study: 0, gaming: 0, friends: 0, general: 0 };
  for (const row of rows) {
    const count = Number(row.count);
    counts.all += count;
    if (isThreadCategory(row.category)) counts[row.category] += count;
  }
  return counts;
}

export async function listThreads(
  db: Db,
  userId: number,
  { category, page }: { category: ThreadCategory | "all"; page: number },
): Promise<ThreadListData> {
  const [profileId, viewer, counts] = await Promise.all([
    viewerProfileId(db, userId),
    viewerFor(db, userId),
    categoryCounts(db),
  ]);
  let query = threadQuery(db, profileId);
  if (category !== "all") query = query.where("threads.category", "=", category);
  const rows = await query
    .orderBy("threads.created_at", "desc")
    .orderBy("threads.id", "desc")
    .limit(THREADS_PAGE_SIZE + 1)
    .offset((page - 1) * THREADS_PAGE_SIZE)
    .execute();
  const now = new Date();
  return {
    signedIn: true,
    hasProfile: profileId !== null,
    category,
    page,
    hasMore: rows.length > THREADS_PAGE_SIZE,
    threads: rows
      .slice(0, THREADS_PAGE_SIZE)
      .map((row) => presentThread(row, viewer, profileId, { preview: true }, now)),
    counts,
  };
}

export async function getThread(
  db: Db,
  userId: number,
  threadId: number,
): Promise<ThreadDetailData | null> {
  const [profileId, viewer] = await Promise.all([
    viewerProfileId(db, userId),
    viewerFor(db, userId),
  ]);
  const row = await threadQuery(db, profileId)
    .where("threads.id", "=", threadId)
    .executeTakeFirst();
  if (!row) return null;
  const replyRows = await db
    .selectFrom("threads_reply")
    .innerJoin("profiles", "profiles.id", "threads_reply.profile_id")
    .innerJoin("users", "users.id", "profiles.user_id")
    .select([
      "threads_reply.id",
      "threads_reply.body",
      "threads_reply.created_at",
      ...authorColumns,
    ])
    .where("threads_reply.thread_id", "=", threadId)
    .orderBy("threads_reply.created_at", "asc")
    .orderBy("threads_reply.id", "asc")
    .execute();
  const now = new Date();
  const thread = presentThread(row, viewer, profileId, { preview: false }, now);
  const replies: ThreadReply[] = replyRows.map((reply) => ({
    id: reply.id,
    body: reply.body,
    author: presentAuthor(reply, viewer),
    createdAt: new Date(reply.created_at).toISOString(),
    createdLabel: timeAgo(reply.created_at, now),
    canDelete:
      profileId !== null &&
      (reply.author_profile_id === profileId || thread.mine),
  }));
  return { hasProfile: profileId !== null, thread, replies };
}

/** The thread as its author typed it, for the edit form. Only the author gets it. */
export async function ownThread(db: Db, profileId: number, threadId: number) {
  return db
    .selectFrom("threads")
    .select(["id", "category", "title", "body"])
    .where("id", "=", threadId)
    .where("profile_id", "=", profileId)
    .executeTakeFirst();
}
