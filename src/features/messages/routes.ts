import { Router, type Request, type Response } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { HttpError } from "../../../middleware/errors.js";
import { limiterFor, tooMany, type Rule } from "../../../lib/rate-limit.js";
import { USERNAME_PATTERN } from "../auth/validation.js";
import { discoveryContext, presentPerson, wantsJson } from "../discover/discovery-helpers.js";
import { getFriendList, getProfileId } from "../friends/queries.js";
import { viewerFor } from "../profile/privacy.js";
import { loadMessageKey } from "./encryption.js";
import { areFriends, findPerson, loadConversation, saveMessage, validateMessage } from "./queries.js";
import type { ConversationData } from "./messages.js";

// Private messages between friends, encrypted before they're saved.
// Table: messages
export const messagesRouter = Router();
messagesRouter.use(requireAuth);
messagesRouter.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  res.vary("Accept");
  next();
});

/** Enough for a real conversation, but stops a script from flooding a friend. */
const MESSAGES_PER_HOUR: Rule = { max: 120, windowMs: 60 * 60_000 };

/** The encryption key, loaded once per app. Without one, messages are turned off. */
function messageKey(req: Request) {
  const { locals } = req.app;
  if (locals.messageKey === undefined) locals.messageKey = loadMessageKey();
  if (!locals.messageKey)
    throw new HttpError(503, "Private messages aren't set up on this server yet.");
  return locals.messageKey;
}

/** The viewer's profile and the friend named in the URL. Only friends can message each other. */
async function conversationContext(req: Request) {
  const { db, userId } = discoveryContext(req);
  const username = req.params.username;
  if (typeof username !== "string" || !USERNAME_PATTERN.test(username))
    throw new HttpError(404, "Student not found.");
  const profileId = await getProfileId(db, userId);
  if (profileId === null) throw new HttpError(409, "Create your profile before messaging friends.");
  const friend = await findPerson(db, username);
  if (!friend || friend.id === profileId) throw new HttpError(404, "Student not found.");
  if (!(await areFriends(db, profileId, friend.id)))
    throw new HttpError(403, "You can only message students in your circle. Send them a friend request first.");
  return { db, userId, profileId, friend };
}

async function conversationData(req: Request): Promise<ConversationData> {
  const { db, userId, profileId, friend } = await conversationContext(req);
  const key = messageKey(req);
  const [viewer, friends, conversation] = await Promise.all([
    viewerFor(db, userId),
    getFriendList(db, profileId),
    loadConversation(db, key, profileId, friend.id),
  ]);
  return {
    friend: presentPerson(friend, viewer, { connection: "friends", requestId: null }),
    ...conversation,
    canSend: !friend.paused,
    friends: friends.map((row) => ({
      username: row.username,
      href: `/messages/${encodeURIComponent(row.username)}`,
    })),
  };
}

const conversationHref = (username: string) => `/messages/${encodeURIComponent(username)}`;

function renderConversation(
  res: Response,
  status: number,
  conversation: ConversationData,
  extra: { values?: Record<string, string>; errors?: Record<string, string> } = {},
) {
  res.status(status).render("pages/messages", {
    title: `Messages with ${conversation.friend.username}`,
    description: "Private messages, encrypted before they're saved.",
    conversation,
    ...extra,
  });
}

/** GET /messages: pick a friend from your circle to message. */
messagesRouter.get("/", (_req, res) => {
  res.redirect(303, "/friends#circle");
});

/**
 * GET /messages/:username: the conversation with a friend, newest at the bottom.
 * Send `Accept: application/json` for the same data as JSON.
 */
messagesRouter.get("/:username", async (req, res) => {
  const conversation = await conversationData(req);
  if (wantsJson(req)) return res.json(conversation);
  renderConversation(res, 200, conversation);
});

/** POST /messages/:username with `body`: encrypts and sends a message to a friend. */
messagesRouter.post("/:username", async (req, res) => {
  const { db, profileId, friend } = await conversationContext(req);
  const key = messageKey(req);
  if (friend.paused)
    throw new HttpError(409, "This student has paused their profile, so they can't get new messages right now.");

  const { text, errors } = validateMessage(req.body);
  if (Object.keys(errors).length) {
    if (wantsJson(req)) return res.status(400).json({ errors });
    const raw = (req.body as Record<string, unknown> | undefined)?.body;
    return renderConversation(res, 400, await conversationData(req), {
      values: { body: typeof raw === "string" ? raw : "" },
      errors,
    });
  }

  // Counted only once the message is valid, so a typo doesn't use up the limit.
  const wait = limiterFor(req)?.hit(`messagesPerUser:${req.user!.id}`, MESSAGES_PER_HOUR);
  if (wait) tooMany(res, wait, "You've sent a lot of messages this hour. Try again later.");

  const saved = await saveMessage(db, key, profileId, friend.id, text);
  if (wantsJson(req))
    return res.status(201).json({
      id: saved.id,
      body: text,
      sentAt: new Date(saved.created_at).toISOString(),
    });
  res.redirect(303, `${conversationHref(friend.username)}#latest`);
});
