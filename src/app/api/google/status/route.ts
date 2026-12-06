import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getCtx, requireParent } from "@/server/auth";
import { importStatus } from "@/server/google";
import { HttpError, route } from "@/server/http";

export const GET = route(async (req) => {
  const db = getDb();
  const ctx = requireParent(await getCtx(db, req));
  const id = req.nextUrl.searchParams.get("id");
  if (!id) throw new HttpError(400, "Missing import.");
  return NextResponse.json(await importStatus(db, ctx.familyId, id));
});

export const dynamic = "force-dynamic";
