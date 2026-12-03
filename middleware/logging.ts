import type { RequestHandler } from "express";

const QUIET = /^\/(health$|assets\/|css\/|favicon|robots\.txt$)/;

/**
 * One line per request: method, path, status, and time taken. Query strings
 * are left out, so searches and redirect targets never end up in the logs.
 * Render keeps stdout as the service's logs.
 */
export function requestLog(): RequestHandler {
  return (req, res, next) => {
    // Routers rewrite req.url while they run, so remember the full path now.
    const path = req.path;
    if (QUIET.test(path)) return next();
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const user = req.user ? ` user=${req.user.id}` : "";
      console.log(`${req.method} ${path} ${res.statusCode} ${ms.toFixed(1)}ms${user}`);
    });
    next();
  };
}
