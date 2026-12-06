import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { runAction } from "@/server/actions";
import { getCtx, requireCtx, withCtxCookies } from "@/server/auth";
import { assertSameOrigin, readJson, route } from "@/server/http";
import { buildHub } from "@/server/hub";
import { debugInfo } from "@/server/debug";

/** The whole picture for the screens. Not signed in or paired: 401, and the app shows the welcome screen. */
export const GET = route(async (req) => {
  const db = getDb();
  const ctx = await getCtx(db, req);
  if (!ctx) return NextResponse.json({ mode: "demo", reason: "signed-out" }, { status: 401 });
  return NextResponse.json({ ...(await buildHub(db, ctx)), _debug: await debugInfo(ctx.familyId) }); // a refresh in the background doesn't extend parent mode
});

/** Every change the app makes. Each action checks who is allowed to do it. */
export const POST = route(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const ctx = requireCtx(await getCtx(db, req));
  const body = await readJson(req);
  const result = await runAction(db, ctx, body);
  return withCtxCookies(NextResponse.json(result), ctx);
});

export const dynamic = "force-dynamic";
