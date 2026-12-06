import { randomBytes } from "node:crypto";
import { databaseLabel, getClient } from "@/db";

/** Temporary: identifies which build and which server instance answered, and what the database really returns. */
const g = globalThis as unknown as { __hubInstance?: string };
const instance = () => (g.__hubInstance ??= randomBytes(3).toString("hex"));

export async function debugInfo(familyId: string) {
  const client = getClient();
  const [members, family] = await Promise.all([
    client.execute({ sql: "select count(*) as n from members where family_id = ?", args: [familyId] }),
    client.execute({ sql: "select weather_lat from families where id = ?", args: [familyId] }),
  ]);
  return {
    commit: (process.env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 7),
    deployment: process.env.VERCEL_DEPLOYMENT_ID ?? null,
    region: process.env.VERCEL_REGION ?? null,
    instance: instance(),
    at: new Date().toISOString(),
    database: databaseLabel(),
    protocol: client.protocol,
    familyId,
    rawMemberCount: Number(members.rows[0]?.n ?? -1),
    rawWeatherLat: family.rows[0]?.weather_lat ?? null,
  };
}
