import type { Database } from "./types.js";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

const envNumber = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};

export function createDatabase(
  connectionString = process.env.DATABASE_URL,
  {
    /** Longest a single query may run, in ms (0 = no limit). Migrations pass 0. */
    statementTimeout = envNumber("DATABASE_STATEMENT_TIMEOUT_MS", 15_000),
  }: { statementTimeout?: number } = {},
) {
  if (!connectionString)
    throw new Error(
      "DATABASE_URL is required. Copy .env.example to .env for local development.",
    );
  const pool = new pg.Pool({
    connectionString,
    max: envNumber("DATABASE_POOL_MAX", 5),
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    ...(statementTimeout ? { statement_timeout: statementTimeout } : {}),
  });
  // A connection that drops while idle (database restart, network blip) emits
  // "error" on the pool. Without a listener Node would crash the whole server;
  // the pool already discards the broken client and opens a new one later.
  pool.on("error", (error) => {
    console.error("Database connection error:", error.message);
  });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
