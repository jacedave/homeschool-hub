import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { assertNotLocked, claimPairingCode, clearFailures, normalizeCode, POLICIES, recordFailure, setDeviceCookie } from "@/server/auth";
import { assertSameOrigin, clientIp, HttpError, readJson, route } from "@/server/http";

/** Connects this screen to a family using the code a parent made. */
export const POST = route(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const body = await readJson(req);
  const code = normalizeCode(String(body.code ?? ""));
  if (code.length !== 6) throw new HttpError(400, "Enter the 6-character code.");

  const key = `pair:${clientIp(req)}`;
  await assertNotLocked(db, key, "Connecting is paused from this network.");
  const result = await claimPairingCode(db, code, typeof body.name === "string" ? body.name : "");
  if (!result) {
    const f = await recordFailure(db, key, POLICIES.pairing);
    throw new HttpError(401, "That code isn't right, or it has expired. Ask a parent for a new one.", { triesLeft: f.triesLeft });
  }
  await clearFailures(db, key);
  const res = NextResponse.json({ ok: true });
  setDeviceCookie(res, result.token);
  return res;
});
