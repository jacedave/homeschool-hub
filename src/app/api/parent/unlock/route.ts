import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { assertNotLocked, clearFailures, getCtx, minutes, PARENT_MODE_MS, POLICIES, recordFailure, requireCtx, setParentModeCookie, verifySecret } from "@/server/auth";
import { assertSameOrigin, HttpError, readJson, route } from "@/server/http";
import { getFamily } from "@/server/hub";

/** Enters "parent mode" on a shared screen with the family PIN. It lasts a few minutes and renews while it's used. */
export const POST = route(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const ctx = requireCtx(await getCtx(db, req));
  if (!ctx.deviceId) return NextResponse.json({ ok: true, parentUntil: null }); // a signed-in parent doesn't need the PIN

  const body = await readJson(req);
  const key = `pin:${ctx.deviceId}`;
  await assertNotLocked(db, key, "The parent PIN is paused for a moment.");

  const fam = await getFamily(db, ctx.familyId);
  const good = await verifySecret(typeof body.pin === "string" ? body.pin : "", fam.pinHash);
  if (!good) {
    const f = await recordFailure(db, key, POLICIES.pin);
    throw new HttpError(401, f.lockedMs ? `That PIN isn't right. Try again in about ${minutes(f.lockedMs)} minute${minutes(f.lockedMs) === 1 ? "" : "s"}.` : "That PIN isn't right.", {
      triesLeft: f.triesLeft,
      lockedMinutes: f.lockedMs ? minutes(f.lockedMs) : 0,
    });
  }
  await clearFailures(db, key);
  const parentUntil = Date.now() + PARENT_MODE_MS;
  const res = NextResponse.json({ ok: true, parentUntil });
  setParentModeCookie(res, ctx.deviceId, ctx.familyId, parentUntil);
  return res;
});
