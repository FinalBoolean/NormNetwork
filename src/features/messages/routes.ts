import { Router, type Request, type Response } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { HttpError } from "../../../middleware/errors.js";
import { LIMITS, limiterFor, tooMany } from "../../../lib/rate-limit.js";
import { getProfileId } from "../friends/queries.js";
import {
  canSee,
  deleteMessage,
  findPerson,
  getConversation,
  listConversations,
  sendMessage,
  validateMessage,
  type PersonRow,
} from "./queries.js";
import { messagesHref, type MessagesInboxData } from "./messages.js";
import { context, wantsJson } from "../../app/request.js";

// Direct messages between friends and dating matches: an inbox and one conversation per pair of students.
// Tables: conversations, messages
export const messagesRouter = Router();

const MAX_ID = 2_147_483_647;
const NEEDS_PROFILE = "Create your profile before sending messages.";

function noCache(res: Response) {
  res.vary("Accept");
  res.set("Cache-Control", "private, no-store");
}

/** A message ID from the URL. Anything else is a missing page, not a bad request. */
function idParam(value: unknown, what = "Message") {
  const text = String(value ?? "");
  if (!/^[1-9]\d{0,9}$/.test(text) || Number(text) > MAX_ID)
    throw new HttpError(404, `${what} not found`);
  return Number(text);
}

/** A ?before=<message id> for older messages. Anything invalid is ignored. */
function beforeParam(value: unknown) {
  const raw = typeof value === "string" ? value : "";
  if (!/^[1-9]\d{0,9}$/.test(raw) || Number(raw) > MAX_ID) return undefined;
  return Number(raw);
}

async function requireProfileId(req: Request) {
  const { db, userId } = context(req);
  const profileId = await getProfileId(db, userId);
  if (profileId === null) throw new HttpError(409, NEEDS_PROFILE);
  return { db, userId, profileId };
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
  deleted: "Message deleted.",
};

function noticeFor(req: Request) {
  for (const [param, message] of Object.entries(NOTICES))
    if (req.query[param] === "1") return message;
  return undefined;
}

// Every answer here is private to the signed-in student, including the login redirect.
messagesRouter.use((_req, res, next) => {
  noCache(res);
  next();
});
messagesRouter.use(requireAuth);

// ---------- The inbox ----------

/**
 * GET /messages: conversations with the most recent activity first, plus
 * friends and dating matches the viewer hasn't messaged yet.
 * Send `Accept: application/json` for the same data as JSON.
 */
messagesRouter.get("/", async (req, res) => {
  const { db, userId } = context(req);
  const profileId = await getProfileId(db, userId);
  const messages: MessagesInboxData =
    profileId === null
      ? { hasProfile: false, conversations: [], friends: [], matches: [], totalUnread: 0 }
      : await listConversations(db, profileId);
  if (wantsJson(req)) return res.json(messages);
  res.render("pages/messages", { title: "Messages", messages, notice: noticeFor(req) });
});

// ---------- One conversation ----------

/** The other student from the URL: 404 when there's no such student or they have no profile. */
async function personParam(req: Request, viewerProfileId: number, what = "Student") {
  const { db } = context(req);
  const person = await findPerson(db, viewerProfileId, String(req.params.username ?? ""));
  if (!person) throw new HttpError(404, `${what} not found`);
  return person;
}

/**
 * The other student for a conversation page or a send. A private or paused
 * profile is a missing page to strangers, as on /users; friends and students
 * with an existing conversation still reach it.
 */
async function visiblePerson(req: Request, viewerProfileId: number, person: PersonRow) {
  const { db } = context(req);
  if (!(await canSee(db, viewerProfileId, person))) throw new HttpError(404, "Student not found");
}

async function renderConversation(
  req: Request,
  res: Response,
  status: number,
  viewerProfileId: number,
  person: PersonRow,
  extra: { before?: number; values?: Record<string, string>; errors?: Record<string, string> } = {},
) {
  const { db } = context(req);
  const conversation = await getConversation(db, viewerProfileId, person, { before: extra.before });
  if (wantsJson(req) && status === 200) return res.json(conversation);
  res.status(status).render("pages/conversation", {
    title: `Messages with ${person.username}`,
    conversation,
    before: extra.before,
    values: extra.values ?? { body: "" },
    errors: extra.errors,
    notice: noticeFor(req),
  });
}

/**
 * GET /messages/:username: the conversation with one student, newest page.
 *   ?before= message id, to show the page of older messages before it
 * Opening it marks the conversation read.
 */
messagesRouter.get("/:username", async (req, res) => {
  const { profileId } = await requireProfileId(req);
  const person = await personParam(req, profileId);
  if (person.profileId === profileId) {
    if (wantsJson(req)) throw new HttpError(400, "You can't message yourself.");
    return res.redirect(303, "/messages");
  }
  await visiblePerson(req, profileId, person);
  await renderConversation(req, res, 200, profileId, person, { before: beforeParam(req.query.before) });
});

/** POST /messages/:username with `body`: sends a message to a friend or dating match. */
messagesRouter.post("/:username", async (req, res) => {
  const { db, userId, profileId } = await requireProfileId(req);
  const person = await personParam(req, profileId);
  if (person.profileId === profileId) throw new HttpError(400, "You can't message yourself.");
  await visiblePerson(req, profileId, person);

  const { values, errors } = validateMessage(req.body);
  if (Object.keys(errors).length) {
    if (wantsJson(req)) return res.status(400).json({ errors });
    return renderConversation(req, res, 400, profileId, person, {
      values: submitted(req.body, ["body"]),
      errors,
    });
  }

  // Counted only once the message is about to be sent, so form errors don't use up the limit.
  const wait = limiterFor(req)?.hit(`messagesPerUser:${userId}`, LIMITS.messagesPerUser);
  if (wait) tooMany(res, wait, "You've sent a lot of messages this hour. Try again later.");

  const message = await sendMessage(db, profileId, person.profileId, values.body);
  if (wantsJson(req)) return res.status(201).json(message);
  res.redirect(303, `${messagesHref(person.username)}#message-${message.id}`);
});

// ---------- Deleting ----------

/** Removes one of the viewer's own messages from a conversation. */
async function removeMessage(req: Request, res: Response) {
  const { db, profileId } = await requireProfileId(req);
  const messageId = idParam(req.params.id);
  const person = await personParam(req, profileId, "Message");
  const deleted = await deleteMessage(db, profileId, person.profileId, messageId);
  if (!deleted) throw new HttpError(404, "Message not found");
  if (wantsJson(req)) return res.json({ message: "Message deleted" });
  // Deleting from an older page goes back to that page.
  const before = beforeParam((req.body as Record<string, unknown> | undefined)?.before);
  res.redirect(303, `${messagesHref(person.username)}?deleted=1${before ? `&before=${before}` : ""}`);
}
messagesRouter.post("/:username/messages/:id/delete", removeMessage);
messagesRouter.delete("/:username/messages/:id", removeMessage);
