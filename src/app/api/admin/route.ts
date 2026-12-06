import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getCtx, requireParent } from "@/server/auth";
import { route } from "@/server/http";
import { buildAdmin } from "@/server/hub";
import { debugInfo } from "@/server/debug";

export const GET = route(async (req) => {
  const db = getDb();
  const ctx = requireParent(await getCtx(db, req));
  return NextResponse.json({ ...(await buildAdmin(db, ctx)), _debug: await debugInfo(ctx.familyId) });
});

export const dynamic = "force-dynamic";
