import type { Kysely } from "kysely";
import type { Database } from "./db/types.js";
import type { RequestHandler } from "express";
import { reactPages } from "./src/app/render.js";
import express from "express";
import { fileURLToPath } from "node:url";
import { routes } from "./src/app/routes.js";
import { notFound, errorHandler } from "./middleware/errors.js";
import { loadUser, rejectCrossSite } from "./middleware/auth.js";
import { securityHeaders } from "./middleware/security.js";
import { requestLog } from "./middleware/logging.js";
import { RateLimiter } from "./lib/rate-limit.js";

const fromRoot = (dir: string) => fileURLToPath(new URL(dir, import.meta.url));

/**
 * How many proxies sit in front of the app. Render puts exactly one load
 * balancer in front of each service, so production trusts one hop: req.ip is
 * then the visitor's address (used for rate limits) and req.protocol is https.
 * Override with TRUST_PROXY (a hop count, or "false").
 */
function trustProxySetting(production: boolean): number | boolean {
  const raw = process.env.TRUST_PROXY?.trim();
  if (raw === "false" || raw === "0") return false;
  if (raw && /^\d+$/.test(raw)) return Number(raw);
  return production ? 1 : false;
}

/**
 * Builds the Express app without starting a server, so tests can create one
 * (see test/app.test.ts). server.ts is what actually listens on a port.
 *
 * Route handlers reach the shared database as `req.app.locals.db`.
 */
export function createApp({
  db,
  assets,
  clientScript,
  logRequests = false,
}: {
  db?: Kysely<Database>;
  assets?: RequestHandler;
  clientScript?: string;
  /** Log one line per request (server.ts turns this on in production). */
  logRequests?: boolean;
} = {}) {
  const production = process.env.NODE_ENV === "production";
  const app = express();
  app.locals.db = db;
  // Counters for log-in, sign-up, and posting limits; one store per app.
  app.locals.rateLimiter = new RateLimiter();
  app.disable("x-powered-by");
  app.set("trust proxy", trustProxySetting(production));

  app.use(securityHeaders({ production }));
  if (logRequests) app.use(requestLog());

  if (assets) app.use(assets);
  // Vite's built files have a content hash in their names, so browsers can keep them forever.
  // dist/assets only holds those bundles (vite.config.ts sets publicDir: false).
  app.use(
    "/assets",
    express.static(fromRoot("./dist/assets/"), { immutable: true, maxAge: "1y" }),
  );
  app.use(reactPages(clientScript));

  // Request bodies: HTML form posts and JSON
  app.use(express.urlencoded({ extended: true, limit: "100kb" }));
  app.use(express.json({ limit: "100kb" }));

  // Static files: public/css/styles.css is served at /css/styles.css. These
  // names don't change when the files do, so browsers check back after an hour.
  app.use(
    express.static(fromRoot("./public/"), {
      index: false,
      maxAge: production ? "1h" : 0,
    }),
  );

  // Values passed to React pages
  app.use((req, res, next) => {
    res.locals.currentPath = req.path;
    next();
  });

  // Auth: block cross-site form posts, then load the logged-in user (req.user,
  // and currentUser in React pages) from the session cookie.
  app.use(rejectCrossSite);
  app.use(loadUser);

  app.use(routes);

  // Must stay last: 404 for unmatched routes, then the error page
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
