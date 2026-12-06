import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { clearAuthCookies, COOKIE, destroySession } from "@/server/auth";
import { assertSameOrigin, route } from "@/server/http";

/** Signs a parent out of this browser. A shared screen stays connected to the family. */
export const POST = route(async (req) => {
  assertSameOrigin(req);
  await destroySession(getDb(), req.cookies.get(COOKIE.session)?.value);
  const res = NextResponse.json({ ok: true });
  clearAuthCookies(res);
  return res;
});
