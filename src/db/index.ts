import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

export type Db = LibSQLDatabase<typeof schema>;

/**
 * The database connection. Production uses Turso (TURSO_DATABASE_URL and TURSO_AUTH_TOKEN). Local development
 * uses a plain SQLite file, so nothing needs to be set up to try the app.
 */
const globalForDb = globalThis as unknown as { __hubDb?: Db; __hubClient?: Client };

export function databaseUrl(): string {
  const url = process.env.TURSO_DATABASE_URL;
  if (url) return url;
  if (process.env.NODE_ENV === "production") {
    throw new Error("TURSO_DATABASE_URL is not set. Add your Turso database URL (and TURSO_AUTH_TOKEN) to the environment variables.");
  }
  return "file:./data/hub.db";
}

/** A safe-to-show description of which database is in use (the host or file, never the token). */
export function databaseLabel(): string {
  try {
    const url = databaseUrl();
    if (url.startsWith("file:")) return `local file (${url.slice(5)})`;
    return new URL(url.replace(/^libsql:/, "https:")).hostname;
  } catch {
    return "unknown";
  }
}

/**
 * Turso's "libsql://" address means "keep one WebSocket open and send everything down it". On a serverless host
 * that pipe can get stuck on a Turso server that stopped receiving updates, and then every read through it is
 * frozen in the past while writes still succeed. Plain HTTPS makes each query its own request, so there is
 * nothing to get stuck.
 */
function connectionUrl(): string {
  return databaseUrl().replace(/^libsql:\/\//i, "https://");
}

/**
 * Every Turso query is an HTTP request made with `fetch`, and Next.js quietly caches `fetch` results in route
 * handlers that only export GET: the same query with the same arguments keeps returning its first-ever answer,
 * forever, across deployments. Asking for "no-store" on every request turns that off at the source, so no route
 * can forget to opt out.
 */
const uncachedFetch: typeof fetch = (input, init) => fetch(input, { ...init, cache: "no-store" });

export function getClient(): Client {
  if (!globalForDb.__hubClient) {
    globalForDb.__hubClient = createClient({ url: connectionUrl(), authToken: process.env.TURSO_AUTH_TOKEN, fetch: uncachedFetch });
  }
  return globalForDb.__hubClient;
}

export function getDb(): Db {
  if (!globalForDb.__hubDb) globalForDb.__hubDb = drizzle(getClient(), { schema });
  return globalForDb.__hubDb;
}

export { schema };
