import type { Request, Response } from "express";
import type { PageProps } from "../../app/App.js";
import { Router } from "express";
import { sql } from "kysely";
import { HttpError } from "../../../middleware/errors.js";
import {
  burnPasswordCheck,
  hashPassword,
  verifyPassword,
} from "./passwords.js";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  cookieOptions,
  createSession,
  deleteSession,
  readCookie,
} from "./sessions.js";
import {
  safeRedirect,
  validateLogin,
  validateSignup,
} from "./validation.js";
import { LIMITS, byIp, limiterFor, rateLimit } from "../../../lib/rate-limit.js";
import { DEMO_USERNAME, demoMode, demoPassword } from "../../../lib/demo.js";

/** The one-click demo log-in, shown on the log-in and sign-up pages when DEMO_MODE=1. */
const demo = () =>
  demoMode() ? { username: DEMO_USERNAME, password: demoPassword() } : undefined;

// Accounts: sign up, log in, log out. Tables: users, sessions
export const authRouter = Router();

const INVALID_LOGIN =
  "That email/username and password don't match an account.";

function requireDb(req: Request) {
  const { db } = req.app.locals;
  if (!db)
    throw new HttpError(
      503,
      "Accounts are unavailable: the database isn't connected.",
    );
  return db;
}

async function startSession(req: Request, res: Response, userId: number) {
  const db = requireDb(req);
  // Replace any session this browser already had.
  await deleteSession(db, readCookie(req, SESSION_COOKIE));
  const { token } = await createSession(db, userId);
  res.cookie(SESSION_COOKIE, token, {
    ...cookieOptions(),
    maxAge: SESSION_TTL_MS,
  });
}

const renderSignup = (
  res: Response,
  status: number,
  { values = {}, errors = {}, next }: Partial<PageProps> = {},
) =>
  res
    .status(status)
    .render("pages/signup", {
      title: "Sign up",
      values,
      errors,
      next,
      demo: demo(),
    });

const renderLogin = (
  res: Response,
  status: number,
  { values = {}, errors = {}, next, notice }: Partial<PageProps> = {},
) =>
  res
    .status(status)
    .render("pages/login", {
      title: "Log in",
      values,
      errors,
      next,
      notice,
      demo: demo(),
    });

// ---------- Sign up ----------

authRouter.get("/signup", (req, res) => {
  if (req.user) return res.redirect("/");
  renderSignup(res, 200, { next: safeRedirect(req.query.next, "") });
});

authRouter.post(
  "/signup",
  rateLimit(
    "signupPerIp",
    byIp,
    "Too many sign-ups from this network. Try again in an hour.",
  ),
  async (req, res) => {
    const next = safeRedirect(req.body?.next, "");
    const { values, errors } = validateSignup(req.body);
    // Never send the password back to the page.
    const shown = { username: values.username, email: values.email };
    if (Object.keys(errors).length)
      return renderSignup(res, 400, { values: shown, errors, next });

    const db = requireDb(req);
    const taken = await db
      .selectFrom("users")
      .select(["email", "username"])
      .where((eb) =>
        eb.or([
          eb("email", "=", values.email),
          eb(sql`lower(username)`, "=", values.username.toLowerCase()),
        ]),
      )
      .execute();
    const conflicts: Record<string, string> = {};
    for (const row of taken) {
      if (row.email === values.email)
        conflicts.email =
          "An account with that email already exists. Try logging in.";
      if (row.username.toLowerCase() === values.username.toLowerCase())
        conflicts.username = "That username is taken.";
    }
    if (Object.keys(conflicts).length)
      return renderSignup(res, 409, { values: shown, errors: conflicts, next });

    let user;
    try {
      user = await db
        .insertInto("users")
        .values({
          username: values.username,
          email: values.email,
          password_hash: await hashPassword(values.password),
        })
        .returning(["id"])
        .executeTakeFirstOrThrow();
    } catch (err) {
      // Two sign-ups racing for the same email/username: the unique index wins.
      if (err instanceof Error && "code" in err && err.code === "23505") {
        const field = String(
          "constraint" in err ? err.constraint : err.message,
        ).includes("username")
          ? "username"
          : "email";
        const message =
          field === "username"
            ? "That username is taken."
            : "An account with that email already exists. Try logging in.";
        return renderSignup(res, 409, {
          values: shown,
          errors: { [field]: message },
          next,
        });
      }
      throw err;
    }

    await startSession(req, res, user.id);
    res.redirect(303, next || "/");
  },
);

// ---------- Log in ----------

authRouter.get("/login", (req, res) => {
  if (req.user) return res.redirect(safeRedirect(req.query.next));
  renderLogin(res, 200, {
    next: safeRedirect(req.query.next, ""),
    notice:
      req.query.logged_out !== undefined
        ? "You've been logged out."
        : req.query.account_deleted !== undefined
          ? "Your account was deleted."
          : undefined,
  });
});

authRouter.post(
  "/login",
  rateLimit(
    "loginPerIp",
    byIp,
    "Too many log-in attempts from this network. Try again in a few minutes.",
  ),
  async (req, res) => {
    const next = safeRedirect(req.body?.next, "");
    const { values, errors } = validateLogin(req.body);
    const shown = { login: values.login };
    if (Object.keys(errors).length)
      return renderLogin(res, 400, { values: shown, errors, next });

    const db = requireDb(req);
    const login = values.login.toLowerCase();

    // Wrong passwords are counted per account (from any network), so one
    // account can't be guessed at from many addresses.
    const limiter = limiterFor(req);
    const failures = `loginFailuresPerAccount:${login}`;
    const wait =
      limiter?.retryAfter(failures, LIMITS.loginFailuresPerAccount) ?? 0;
    if (wait) {
      res.set("Retry-After", String(wait));
      return renderLogin(res, 429, {
        values: shown,
        errors: {
          form: `Too many wrong passwords for this account. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? "s" : ""}.`,
        },
        next,
      });
    }

    const user = await db
      .selectFrom("users")
      .select(["id", "password_hash"])
      .where(
        login.includes("@") ? sql`email` : sql`lower(username)`,
        "=",
        login,
      )
      .executeTakeFirst();

    const ok = user
      ? await verifyPassword(values.password, user.password_hash)
      : await burnPasswordCheck(values.password);
    // Same message for unknown account and wrong password, so the form can't be
    // used to find out who has an account.
    if (!ok || !user) {
      limiter?.hit(failures, LIMITS.loginFailuresPerAccount);
      return renderLogin(res, 401, {
        values: shown,
        errors: { form: INVALID_LOGIN },
        next,
      });
    }

    limiter?.reset(failures);
    await startSession(req, res, user.id);
    res.redirect(303, next || "/");
  },
);

// ---------- Log out ----------

// POST only: a GET link could be triggered by an <img> tag on another site.
authRouter.post("/logout", async (req, res) => {
  const token = readCookie(req, SESSION_COOKIE);
  const { db } = req.app.locals;
  if (token && db) await deleteSession(db, token);
  res.clearCookie(SESSION_COOKIE, cookieOptions());
  res.redirect(303, "/login?logged_out");
});
