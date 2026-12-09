import { Router, type Request, type Response } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { HttpError } from "../../../middleware/errors.js";
import { LIMITS, limiterFor, tooMany } from "../../../lib/rate-limit.js";
import {
  getThread,
  listThreads,
  ownThread,
  validateReply,
  validateThread,
} from "./queries.js";
import { isThreadCategory, type ThreadCategory } from "./threads.js";
import { context, wantsJson } from "../../app/request.js";

// Public Threads: posts under a category, replies, and likes.
// Tables: threads, threads_reply, thread_likes
export const threadsRouter = Router();

const MAX_ID = 2_147_483_647;
const MAX_PAGE = 1000;
const NEEDS_PROFILE = "Create your profile before posting.";

function noCache(res: Response) {
  res.vary("Accept");
  res.set("Cache-Control", "private, no-store");
}

/** A thread or reply ID from the URL. Anything else is a missing page, not a bad request. */
function idParam(value: unknown, what = "Thread") {
  const text = String(value ?? "");
  if (!/^[1-9]\d{0,9}$/.test(text) || Number(text) > MAX_ID)
    throw new HttpError(404, `${what} not found`);
  return Number(text);
}

function pageParam(req: Request) {
  const raw = typeof req.query.page === "string" ? req.query.page : "";
  return /^\d{1,4}$/.test(raw) ? Math.min(Math.max(Number(raw), 1), MAX_PAGE) : 1;
}

function categoryParam(req: Request): ThreadCategory | "all" {
  const raw = typeof req.query.category === "string" ? req.query.category.toLowerCase() : "";
  return isThreadCategory(raw) ? raw : "all";
}

/** Where a like or delete form may send the browser back to: only thread pages. */
const RETURN_PATH = /^\/threads(\/[1-9]\d{0,9})?(\?[^\r\n#\\]*)?(#[A-Za-z][\w-]*)?$/;
const returnPath = (value: unknown, fallback: string) =>
  typeof value === "string" && RETURN_PATH.test(value) ? value : fallback;

async function requireProfileId(req: Request) {
  const { db, userId } = context(req);
  const profile = await db
    .selectFrom("profiles")
    .select("id")
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!profile) throw new HttpError(409, NEEDS_PROFILE);
  return { db, userId, profileId: profile.id };
}

/** Copies submitted text back into the form so nothing is lost on errors. */
function submitted(body: unknown, fields: string[]) {
  const values: Record<string, string> = {};
  if (!body || typeof body !== "object") return values;
  for (const field of fields) {
    const value = (body as Record<string, unknown>)[field];
    if (typeof value === "string") values[field] = value;
  }
  return values;
}

const NOTICES: Record<string, string> = {
  deleted: "Thread deleted.",
  edited: "Saved your changes.",
  reply_deleted: "Reply removed.",
};

function noticeFor(req: Request) {
  for (const [param, message] of Object.entries(NOTICES))
    if (req.query[param] === "1") return message;
  return undefined;
}

// ---------- The list ----------

/**
 * GET /threads: newest threads first.
 *   ?category= study, gaming, friends, or general
 *   ?page=     page number, starting at 1
 * Logged-out visitors see a sign-in prompt: threads are for UNC Charlotte students.
 * Send `Accept: application/json` for the same data as JSON.
 */
threadsRouter.get("/", async (req, res) => {
  noCache(res);
  const category = categoryParam(req);
  const page = pageParam(req);
  const db = req.app.locals.db;
  if (!req.user || !db) {
    if (wantsJson(req)) throw new HttpError(401, "You need to log in first.");
    return res.render("pages/threads", {
      title: "Threads",
      threads: {
        signedIn: false,
        hasProfile: false,
        category,
        page: 1,
        hasMore: false,
        threads: [],
        counts: { all: 0, study: 0, gaming: 0, friends: 0, general: 0 },
      },
    });
  }
  const threads = await listThreads(db, req.user.id, { category, page });
  if (wantsJson(req)) return res.json(threads);
  res.render("pages/threads", { title: "Threads", threads, notice: noticeFor(req) });
});

threadsRouter.use(requireAuth);

// ---------- Posting ----------

function renderForm(
  res: Response,
  status: number,
  props: {
    mode: "new" | "edit";
    threadId?: number;
    hasProfile: boolean;
    values: Record<string, string>;
    errors?: Record<string, string>;
  },
) {
  const { values, errors, ...threadForm } = props;
  res.status(status).render("pages/thread_form", {
    title: props.mode === "new" ? "New thread" : "Edit thread",
    threadForm,
    values,
    errors,
  });
}

threadsRouter.get("/new", async (req, res) => {
  const { db, userId } = context(req);
  noCache(res);
  const profile = await db
    .selectFrom("profiles")
    .select("id")
    .where("user_id", "=", userId)
    .executeTakeFirst();
  const category = categoryParam(req);
  const title = typeof req.query.title === "string" ? req.query.title.slice(0, 100) : "";
  renderForm(res, 200, {
    mode: "new",
    hasProfile: !!profile,
    values: { category: category === "all" ? "" : category, title, body: "" },
  });
});

/** Counts a post that is about to be saved, so typos and form errors don't use up the limit. */
function countPost(req: Request, res: Response, rule: "threadsPerUser" | "repliesPerUser", message: string) {
  const wait = limiterFor(req)?.hit(`${rule}:${req.user!.id}`, LIMITS[rule]);
  if (wait) tooMany(res, wait, message);
}

threadsRouter.post("/", async (req, res) => {
  const { db, profileId } = await requireProfileId(req);
  const { values, errors } = validateThread(req.body);
  if (Object.keys(errors).length) {
    if (wantsJson(req)) return res.status(400).json({ errors });
    return renderForm(res, 400, {
      mode: "new",
      hasProfile: true,
      values: submitted(req.body, ["category", "title", "body"]),
      errors,
    });
  }
  countPost(req, res, "threadsPerUser", "You've started a lot of threads this hour. Try again later.");
  const thread = await db
    .insertInto("threads")
    .values({ ...values, profile_id: profileId })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (wantsJson(req))
    return res.status(201).json(await getThread(db, req.user!.id, thread.id));
  res.redirect(303, `/threads/${thread.id}`);
});

// ---------- One thread ----------

threadsRouter.get("/:id", async (req, res) => {
  const { db, userId } = context(req);
  const id = idParam(req.params.id);
  noCache(res);
  const thread = await getThread(db, userId, id);
  if (!thread) throw new HttpError(404, "Thread not found");
  if (wantsJson(req)) return res.json(thread);
  res.render("pages/thread", {
    title: thread.thread.title,
    thread,
    notice: noticeFor(req),
  });
});

threadsRouter.get("/:id/edit", async (req, res) => {
  const { db, profileId } = await requireProfileId(req);
  const id = idParam(req.params.id);
  noCache(res);
  const thread = await ownThread(db, profileId, id);
  if (!thread) throw new HttpError(404, "Thread not found");
  renderForm(res, 200, {
    mode: "edit",
    threadId: id,
    hasProfile: true,
    values: { category: thread.category, title: thread.title, body: thread.body },
  });
});

async function editThread(req: Request, res: Response) {
  const { db, profileId } = await requireProfileId(req);
  const id = idParam(req.params.id);
  if (!(await ownThread(db, profileId, id))) throw new HttpError(404, "Thread not found");
  const { values, errors } = validateThread(req.body);
  if (Object.keys(errors).length) {
    if (wantsJson(req)) return res.status(400).json({ errors });
    return renderForm(res, 400, {
      mode: "edit",
      threadId: id,
      hasProfile: true,
      values: submitted(req.body, ["category", "title", "body"]),
      errors,
    });
  }
  const updated = await db
    .updateTable("threads")
    .set({ ...values, updated_at: new Date() })
    .where("id", "=", id)
    .where("profile_id", "=", profileId)
    .returning("id")
    .executeTakeFirst();
  if (!updated) throw new HttpError(404, "Thread not found");
  if (wantsJson(req)) return res.json(await getThread(db, req.user!.id, id));
  res.redirect(303, `/threads/${id}?edited=1`);
}
threadsRouter.post("/:id/edit", editThread);
threadsRouter.patch("/:id", editThread);

async function deleteThread(req: Request, res: Response) {
  const { db, profileId } = await requireProfileId(req);
  const id = idParam(req.params.id);
  const deleted = await db
    .deleteFrom("threads")
    .where("id", "=", id)
    .where("profile_id", "=", profileId)
    .returning("id")
    .executeTakeFirst();
  if (!deleted) throw new HttpError(404, "Thread not found");
  if (wantsJson(req)) return res.json({ message: "Thread deleted" });
  res.redirect(303, "/threads?deleted=1");
}
threadsRouter.post("/:id/delete", deleteThread);
threadsRouter.delete("/:id", deleteThread);

// ---------- Replies ----------

threadsRouter.post("/:id/replies", async (req, res) => {
  const { db, userId, profileId } = await requireProfileId(req);
  const id = idParam(req.params.id);
  const thread = await db
    .selectFrom("threads")
    .select("id")
    .where("id", "=", id)
    .executeTakeFirst();
  if (!thread) throw new HttpError(404, "Thread not found");

  const { values, errors } = validateReply(req.body);
  if (Object.keys(errors).length) {
    if (wantsJson(req)) return res.status(400).json({ errors });
    const detail = await getThread(db, userId, id);
    if (!detail) throw new HttpError(404, "Thread not found");
    return res.status(400).render("pages/thread", {
      title: detail.thread.title,
      thread: detail,
      values: submitted(req.body, ["body"]),
      errors,
    });
  }

  countPost(req, res, "repliesPerUser", "You've replied a lot this hour. Try again later.");

  const reply = await db
    .insertInto("threads_reply")
    .values({ thread_id: id, profile_id: profileId, body: values.body })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (wantsJson(req)) return res.status(201).json({ id: reply.id, thread_id: id, body: values.body });
  res.redirect(303, `/threads/${id}#reply-${reply.id}`);
});

async function deleteReply(req: Request, res: Response) {
  const { db, profileId } = await requireProfileId(req);
  const id = idParam(req.params.id);
  const replyId = idParam(req.params.replyId, "Reply");
  // The reply's author, or the author of the thread it's on, may remove it.
  const deleted = await db
    .deleteFrom("threads_reply")
    .where("id", "=", replyId)
    .where("thread_id", "=", id)
    .where((eb) =>
      eb.or([
        eb("profile_id", "=", profileId),
        eb.exists(
          eb
            .selectFrom("threads")
            .select("threads.id")
            .where("threads.id", "=", id)
            .where("threads.profile_id", "=", profileId),
        ),
      ]),
    )
    .returning("id")
    .executeTakeFirst();
  if (!deleted) throw new HttpError(404, "Reply not found");
  if (wantsJson(req)) return res.json({ message: "Reply deleted" });
  res.redirect(303, `/threads/${id}?reply_deleted=1`);
}
threadsRouter.post("/:id/replies/:replyId/delete", deleteReply);
threadsRouter.delete("/:id/replies/:replyId", deleteReply);

// ---------- Likes ----------

async function setLike(req: Request, res: Response, liked: boolean) {
  const { db, profileId } = await requireProfileId(req);
  const id = idParam(req.params.id);
  const thread = await db
    .selectFrom("threads")
    .select("id")
    .where("id", "=", id)
    .executeTakeFirst();
  if (!thread) throw new HttpError(404, "Thread not found");
  if (liked)
    await db
      .insertInto("thread_likes")
      .values({ thread_id: id, profile_id: profileId })
      .onConflict((oc) => oc.columns(["thread_id", "profile_id"]).doNothing())
      .execute();
  else
    await db
      .deleteFrom("thread_likes")
      .where("thread_id", "=", id)
      .where("profile_id", "=", profileId)
      .execute();
  if (wantsJson(req)) {
    const row = await db
      .selectFrom("thread_likes")
      .select((eb) => eb.fn.countAll<string | number>().as("count"))
      .where("thread_id", "=", id)
      .executeTakeFirstOrThrow();
    return res.json({ liked, like_count: Number(row.count) });
  }
  res.redirect(303, returnPath(req.body?.returnTo, `/threads/${id}`));
}
threadsRouter.post("/:id/like", (req, res) => setLike(req, res, true));
threadsRouter.post("/:id/unlike", (req, res) => setLike(req, res, false));
threadsRouter.delete("/:id/like", (req, res) => setLike(req, res, false));
