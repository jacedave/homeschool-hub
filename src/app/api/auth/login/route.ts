import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { checkLogin } from "@/server/accounts";
import { assertNotLocked, clearFailures, createSession, normalizeEmail, POLICIES, recordFailure, setSessionCookie } from "@/server/auth";
import { assertSameOrigin, clientIp, HttpError, readJson, route } from "@/server/http";

export const POST = route(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const body = await readJson(req);
  const email = normalizeEmail(String(body.email ?? ""));

  // Wrong tries are counted for the account and, more loosely, for the address they come from.
  const accountKey = `login:${email}`;
  const ipKey = `loginip:${clientIp(req)}`;
  await assertNotLocked(db, accountKey, "Sign-in is paused for this account.");
  await assertNotLocked(db, ipKey, "Sign-in is paused from this network.");

  const user = await checkLogin(db, email, String(body.password ?? ""));
  if (!user) {
    const a = await recordFailure(db, accountKey, POLICIES.login);
    await recordFailure(db, ipKey, { ...POLICIES.login, maxFails: 25 });
    throw new HttpError(401, "That email and password don't match.", { triesLeft: a.triesLeft });
  }
  await clearFailures(db, accountKey);
  const token = await createSession(db, user.id, user.familyId);
  const res = NextResponse.json({ ok: true });
  setSessionCookie(res, token);
  return res;
});
