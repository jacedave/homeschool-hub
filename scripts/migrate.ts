/**
 * Applies any new migrations from ./drizzle to the database. Safe to run any number of times: migrations that
 * were already applied are skipped. Runs automatically before every build.
 */
import { migrate } from "drizzle-orm/libsql/migrator";
import { getDb, getClient, databaseUrl } from "../src/db";

async function main() {
  // Builds without a database configured (like a quick local check) skip this step.
  if (process.env.NODE_ENV === "production" && !process.env.TURSO_DATABASE_URL) {
    console.log("No TURSO_DATABASE_URL set: skipping database migrations.");
    return;
  }
  const url = databaseUrl();
  console.log(`Migrating ${url.startsWith("file:") ? url : url.replace(/\/\/.*@/, "//")} ...`);
  await migrate(getDb(), { migrationsFolder: "./drizzle" });
  getClient().close();
  console.log("Database is up to date.");
}

main().catch((e) => {
  console.error("Migration failed:", e);
  process.exit(1);
});
