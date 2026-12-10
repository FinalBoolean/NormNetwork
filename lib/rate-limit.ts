import type { Request, RequestHandler, Response } from "express";
import { HttpError } from "../middleware/errors.js";

/**
 * Small fixed-window rate limiter kept in memory.
 *
 * Each app (see createApp) gets its own store in `app.locals.rateLimiter`, so
 * tests never share counters. The store lives in one Node process: with a
 * single Render instance that is the whole site. If the app is ever scaled to
 * several instances, move these counters to Postgres or Redis.
 */
export interface Rule {
  /** Most hits allowed per window. */
  max: number;
  windowMs: number;
}

type Bucket = { count: number; resetAt: number };

const SWEEP_AT = 10_000;

export class RateLimiter {
  private buckets = new Map<string, Bucket>();

  constructor(private now: () => number = Date.now) {}

  private bucket(id: string, rule: Rule) {
    const now = this.now();
    let bucket = this.buckets.get(id);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + rule.windowMs };
      this.buckets.set(id, bucket);
      if (this.buckets.size > SWEEP_AT) this.sweep(now);
    }
    return bucket;
  }

  private sweep(now: number) {
    for (const [id, bucket] of this.buckets)
      if (bucket.resetAt <= now) this.buckets.delete(id);
  }

  /** Seconds until `id` may try again, or 0 when it is under the limit. */
  retryAfter(id: string, rule: Rule) {
    const bucket = this.buckets.get(id);
    if (!bucket || bucket.resetAt <= this.now() || bucket.count < rule.max) return 0;
    return Math.max(1, Math.ceil((bucket.resetAt - this.now()) / 1000));
  }

  /** Counts one hit. Returns seconds to wait when this hit went over the limit, else 0. */
  hit(id: string, rule: Rule) {
    const bucket = this.bucket(id, rule);
    bucket.count += 1;
    if (bucket.count <= rule.max) return 0;
    return Math.max(1, Math.ceil((bucket.resetAt - this.now()) / 1000));
  }

  reset(id: string) {
    this.buckets.delete(id);
  }
}

/** Limits used across the app. Generous per IP because campus Wi-Fi shares addresses. */
export const LIMITS = {
  loginPerIp: { max: 100, windowMs: 15 * 60_000 },
  // Wrong passwords for one account, from anywhere. Cleared by a successful log-in.
  loginFailuresPerAccount: { max: 10, windowMs: 15 * 60_000 },
  signupPerIp: { max: 50, windowMs: 60 * 60_000 },
  passwordChangePerUser: { max: 10, windowMs: 15 * 60_000 },
  threadsPerUser: { max: 10, windowMs: 60 * 60_000 },
  repliesPerUser: { max: 60, windowMs: 60 * 60_000 },
  friendRequestsPerUser: { max: 60, windowMs: 60 * 60_000 },
  messagesPerUser: { max: 120, windowMs: 60 * 60_000 },
} satisfies Record<string, Rule>;

export function limiterFor(req: Request): RateLimiter | undefined {
  return req.app.locals.rateLimiter;
}

export function tooMany(res: Response, retryAfter: number, message: string): never {
  res.set("Retry-After", String(retryAfter));
  throw new HttpError(429, message);
}

/**
 * Middleware that counts every request it sees under `name`, keyed by
 * `key(req)` (for example the client IP or the signed-in user). A null key
 * skips counting.
 */
export function rateLimit(
  name: keyof typeof LIMITS,
  key: (req: Request) => string | number | null | undefined,
  message = "You're doing that too often. Wait a few minutes and try again.",
): RequestHandler {
  const rule = LIMITS[name];
  return (req, res, next) => {
    const limiter = limiterFor(req);
    const id = key(req);
    if (!limiter || id === null || id === undefined) return next();
    const wait = limiter.hit(`${name}:${id}`, rule);
    if (wait) tooMany(res, wait, message);
    next();
  };
}

export const byIp = (req: Request) => req.ip ?? req.socket.remoteAddress ?? "unknown";
export const byUser = (req: Request) => req.user?.id ?? null;
