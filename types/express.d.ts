import type { Kysely } from "kysely";
import type { Database } from "../db/types.js";
import type { SessionUser } from "../src/app/App.js";
import type { RateLimiter } from "../lib/rate-limit.js";
declare global {
  namespace Express {
    interface Request {
      user?: SessionUser | null;
    }
    interface Locals {
      db?: Kysely<Database>;
      rateLimiter?: RateLimiter;
      currentUser?: SessionUser | null;
      currentPath?: string;
    }
  }
}
