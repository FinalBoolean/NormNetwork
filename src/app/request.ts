import type { Request } from "express";
import { HttpError } from "../../middleware/errors.js";

export function context(req: Request) {
  if (!req.user) throw new HttpError(401, "You need to log in first.");
  const db = req.app.locals.db;
  if (!db)
    throw new HttpError(
      503,
      "Profiles are unavailable: the database isn't connected.",
    );
  return { db, userId: req.user.id };
}

export const wantsJson = (req: Request) =>
  req.is("application/json") || req.accepts(["html", "json"]) === "json";
