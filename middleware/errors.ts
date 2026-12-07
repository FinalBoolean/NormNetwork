import type { Request, Response, NextFunction } from "express";
/**
 * Throw this from a route to send a specific status code:
 *   throw new HttpError(403, "You can only edit your own profile.");
 */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.status = status;
  }
}

export function notFound(req: Request, res: Response) {
  res.status(404).render("pages/error", {
    title: "Page not found",
    status: 404,
    message: `We couldn't find ${req.path}.`,
  });
}

/** Friendly messages for client errors raised by Express's body parsers. */
const PARSER_MESSAGES: Record<string, string> = {
  "entity.parse.failed": "The request body isn't valid JSON.",
  "entity.too.large": "That request is too large.",
  "parameters.too.many": "That form has too many fields.",
  "charset.unsupported": "That character set isn't supported.",
  "encoding.unsupported": "That content encoding isn't supported.",
};

/** The status to send: ours, or a 4xx that Express or a library attached to the error. */
function statusOf(err: unknown) {
  if (err instanceof HttpError) return err.status;
  if (err && typeof err === "object") {
    const status = (err as { status?: unknown; statusCode?: unknown }).status ??
      (err as { statusCode?: unknown }).statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) return status;
  }
  return 500;
}

// Express 5 sends errors thrown in async route handlers here automatically.
// Keep all 4 parameters: Express recognizes error handlers by their 4 arguments.
export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  next: NextFunction,
) {
  // The response already started streaming: let Express close the connection.
  if (res.headersSent) return next(err);

  const status = statusOf(err);
  if (status >= 500) console.error(err);

  const type = (err as { type?: unknown }).type;
  const parserMessage = typeof type === "string" ? PARSER_MESSAGES[type] : undefined;
  // Hide internal error details from users in production
  const message =
    status >= 500
      ? process.env.NODE_ENV === "production"
        ? "Something went wrong."
        : err.message
      : (parserMessage ?? err.message);

  if (req.accepts(["html", "json"]) === "json") {
    res.status(status).json({ error: message });
  } else {
    res
      .status(status)
      .render("pages/error", { title: "Error", status, message });
  }
}
