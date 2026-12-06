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

export function getClient(): Client {
  if (!globalForDb.__hubClient) {
    globalForDb.__hubClient = createClient({ url: databaseUrl(), authToken: process.env.TURSO_AUTH_TOKEN });
  }
  return globalForDb.__hubClient;
}

export function getDb(): Db {
  if (!globalForDb.__hubDb) globalForDb.__hubDb = drizzle(getClient(), { schema });
  return globalForDb.__hubDb;
}

export { schema };
