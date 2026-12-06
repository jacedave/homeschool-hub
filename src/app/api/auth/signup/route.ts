import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { createFamily } from "@/server/accounts";
import { assertNotLocked, createSession, POLICIES, recordFailure, setSessionCookie } from "@/server/auth";
import { assertSameOrigin, clientIp, HttpError, readJson, route } from "@/server/http";

export const POST = route(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const body = await readJson(req);

  // While the app is being shared with just a few families, a signup code (SIGNUP_CODE) keeps strangers out.
  const required = process.env.SIGNUP_CODE;
  if (required && body.signupCode !== required) throw new HttpError(403, "That signup code isn't right.");

  // Each signup attempt counts, so one address can't create families in bulk.
  const key = `signup:${clientIp(req)}`;
  await assertNotLocked(db, key, "Too many accounts were created from here.");
  await recordFailure(db, key, POLICIES.signup);

  const { familyId, userId } = await createFamily(db, {
    email: String(body.email ?? ""),
    password: String(body.password ?? ""),
    name: String(body.name ?? ""),
    familyName: String(body.familyName ?? ""),
    pin: String(body.pin ?? ""),
    timezone: typeof body.timezone === "string" ? body.timezone : undefined,
  });
  const token = await createSession(db, userId, familyId);
  const res = NextResponse.json({ ok: true });
  setSessionCookie(res, token);
  return res;
});
