import express from "express";
import { readFileSync, existsSync } from "node:fs";
import { createApp } from "./app.js";
import { createDatabase } from "./db/index.js";
import { deleteExpiredSessions } from "./src/features/auth/sessions.js";

const port = Number(process.env.PORT ?? 3000);
const db = createDatabase();
const production = process.env.NODE_ENV === "production";
let vite: import("vite").ViteDevServer | undefined;
let clientScript: string;
if (production) {
  const manifestPath = new URL("./dist/.vite/manifest.json", import.meta.url);
  if (!existsSync(manifestPath))
    throw new Error("Run npm run build before starting in production.");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  clientScript = `/${manifest["src/main.tsx"].file}`;
} else {
  const { createServer } = await import("vite");
  vite = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
  });
  clientScript = "/src/main.tsx";
}
const app = createApp({
  db,
  assets: vite?.middlewares as express.RequestHandler | undefined,
  clientScript,
  logRequests: production || process.env.LOG_REQUESTS === "1",
});

const server = app.listen(port, () => {
  console.log(`Norm's Network running at http://localhost:${port}`);
});
// Keep idle connections open longer than the load balancer in front of us
// does, so it never reuses a connection Node has just closed (a source of 502s).
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// Expired sessions are already ignored at log-in; this keeps the table small.
const cleanup = setInterval(
  () => {
    deleteExpiredSessions(db)
      .then((count) => count && console.log(`Removed ${count} expired sessions.`))
      .catch((error) => console.error("Session cleanup failed:", error.message));
  },
  60 * 60 * 1000,
);
cleanup.unref();

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});

// Close the server and database pool cleanly on Ctrl+C or container stop.
// Render sends SIGTERM and waits before killing the process; give in-flight
// requests up to 10 seconds to finish.
let shuttingDown = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down.`);
    clearInterval(cleanup);
    const force = setTimeout(() => {
      console.error("Shutdown took too long; exiting.");
      process.exit(1);
    }, 10_000);
    force.unref();
    server.close(async () => {
      await vite?.close();
      await db.destroy();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
