import { Router, type Request, type Response } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { HttpError } from "../../../middleware/errors.js";
import { hashPassword, verifyPassword } from "../auth/passwords.js";
import { LIMITS, limiterFor, tooMany } from "../../../lib/rate-limit.js";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  cookieOptions,
  countSessions,
  createSession,
  deleteOtherSessions,
  readCookie,
} from "../auth/sessions.js";
import { PASSWORD_MAX, PASSWORD_MIN } from "../auth/validation.js";
import type { AccountData } from "./AccountPage.js";

// Account settings: change password, sign out other devices, delete the
// account. Tables: users, sessions (deleting a user removes everything else).
export const accountRouter = Router();
accountRouter.use(requireAuth);

type Errors = Record<string, string>;

function context(req: Request) {
  if (!req.user) throw new HttpError(401, "You need to log in first.");
  const db = req.app.locals.db;
  if (!db) throw new HttpError(503, "Accounts are unavailable: the database isn't connected.");
  return { db, user: req.user };
}

const wantsJson = (req: Request) =>
  req.is("application/json") || req.accepts(["html", "json"]) === "json";

const str = (value: unknown) => (typeof value === "string" ? value : "");

const NOTICES: Record<string, string> = {
  password: "Password changed. You've been signed out everywhere else.",
  sessions: "Signed out of every other device.",
};

async function accountData(req: Request): Promise<AccountData> {
  const { db, user } = context(req);
  const [row, sessions] = await Promise.all([
    db.selectFrom("users").select(["created_at"]).where("id", "=", user.id).executeTakeFirstOrThrow(),
    countSessions(db, user.id),
  ]);
  return {
    username: user.username,
    email: user.email,
    memberSince: new Date(row.created_at).toISOString(),
    otherSessions: Math.max(0, sessions - 1),
  };
}

async function render(req: Request, res: Response, status = 200, errors?: Errors, notice?: string) {
  res.set("Cache-Control", "private, no-store");
  res.status(status).render("pages/account", {
    title: "Account settings",
    account: await accountData(req),
    errors,
    notice,
  });
}

/** Counts a password check against the per-user limit, so a stolen session can't guess it. */
function checkPasswordLimit(req: Request, res: Response) {
  const wait = limiterFor(req)?.hit(`passwordChangePerUser:${req.user!.id}`, LIMITS.passwordChangePerUser);
  if (wait) tooMany(res, wait, "Too many password attempts. Wait a few minutes and try again.");
}

async function passwordMatches(req: Request, password: string) {
  const { db, user } = context(req);
  const row = await db
    .selectFrom("users")
    .select("password_hash")
    .where("id", "=", user.id)
    .executeTakeFirst();
  return Boolean(row && (await verifyPassword(password, row.password_hash)));
}

function invalid(req: Request, res: Response, errors: Errors) {
  if (wantsJson(req)) return res.status(400).json({ errors });
  return render(req, res, 400, errors);
}

accountRouter.get("/", async (req, res) => {
  const notice = typeof req.query.saved === "string" ? NOTICES[req.query.saved] : undefined;
  if (wantsJson(req)) return res.json(await accountData(req));
  await render(req, res, 200, undefined, notice);
});

// ---------- Change password ----------

accountRouter.post("/password", async (req, res) => {
  const { db, user } = context(req);
  const current = str(req.body?.current_password);
  const next = str(req.body?.new_password);
  const confirm = str(req.body?.confirm_password);
  const errors: Errors = {};
  if (!current) errors.current_password = "Enter your current password.";
  if (!next) errors.new_password = "Choose a new password.";
  else if (next.length < PASSWORD_MIN)
    errors.new_password = `Passwords must be at least ${PASSWORD_MIN} characters.`;
  else if (next.length > PASSWORD_MAX)
    errors.new_password = `Passwords can be at most ${PASSWORD_MAX} characters.`;
  else if (next !== confirm) errors.confirm_password = "Passwords don't match.";
  else if (next === current) errors.new_password = "Choose a password you aren't using now.";
  if (Object.keys(errors).length) return invalid(req, res, errors);

  checkPasswordLimit(req, res);
  if (!(await passwordMatches(req, current)))
    return invalid(req, res, { current_password: "That isn't your current password." });

  await db
    .updateTable("users")
    .set({ password_hash: await hashPassword(next) })
    .where("id", "=", user.id)
    .execute();
  // A changed password signs out every other device, and this browser gets a
  // fresh session token too.
  await deleteOtherSessions(db, user.id, undefined);
  const { token } = await createSession(db, user.id);
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_TTL_MS });
  limiterFor(req)?.reset(`passwordChangePerUser:${user.id}`);
  if (wantsJson(req)) return res.json({ message: "Password changed" });
  res.redirect(303, "/account?saved=password");
});

// ---------- Sign out other devices ----------

accountRouter.post("/sessions/revoke", async (req, res) => {
  const { db, user } = context(req);
  const signedOut = await deleteOtherSessions(db, user.id, readCookie(req, SESSION_COOKIE));
  if (wantsJson(req)) return res.json({ signed_out: signedOut });
  res.redirect(303, "/account?saved=sessions");
});

// ---------- Delete account ----------

accountRouter.post("/delete", async (req, res) => {
  const { db, user } = context(req);
  const password = str(req.body?.password);
  const typed = str(req.body?.confirm).trim();
  const errors: Errors = {};
  if (typed.toLowerCase() !== user.username.toLowerCase())
    errors.confirm = `Type your username, ${user.username}, to confirm.`;
  if (!password) errors.password = "Enter your password.";
  if (Object.keys(errors).length) return invalid(req, res, errors);

  checkPasswordLimit(req, res);
  if (!(await passwordMatches(req, password)))
    return invalid(req, res, { password: "That password isn't right." });

  // Cascades to sessions, the profile, photos, partner profiles, friends,
  // friend requests, threads, replies, and likes.
  await db.deleteFrom("users").where("id", "=", user.id).execute();
  res.clearCookie(SESSION_COOKIE, cookieOptions());
  if (wantsJson(req)) return res.json({ message: "Account deleted" });
  res.redirect(303, "/login?account_deleted");
});
