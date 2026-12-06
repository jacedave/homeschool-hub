import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getCtx, requireParent } from "@/server/auth";
import { route } from "@/server/http";
import { buildAdmin } from "@/server/hub";

export const GET = route(async (req) => {
  const db = getDb();
  const ctx = requireParent(await getCtx(db, req));
  return NextResponse.json(await buildAdmin(db, ctx));
});

export const dynamic = "force-dynamic";
