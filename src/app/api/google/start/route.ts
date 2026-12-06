import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getCtx, randomToken, requireParent, signValue } from "@/server/auth";
import { appOrigin, authUrl, googleConfigured } from "@/server/google";
import { HttpError, route } from "@/server/http";

/** Sends a parent to Google to allow picking photos. */
export const GET = route(async (req) => {
  const ctx = requireParent(await getCtx(getDb(), req));
  if (!googleConfigured()) throw new HttpError(501, "Google Photos isn't set up for this app yet.");
  const nonce = randomToken();
  // The state ties the trip to this family and this browser, so a stray link can't start or finish an import.
  const state = signValue(`${ctx.familyId}.${nonce}.${Date.now() + 10 * 60 * 1000}`);
  const res = NextResponse.redirect(authUrl(req, state));
  res.cookies.set("hub_gstate", nonce, { httpOnly: true, sameSite: "lax", secure: appOrigin(req).startsWith("https"), path: "/", maxAge: 600 });
  return res;
});

export const dynamic = "force-dynamic";
