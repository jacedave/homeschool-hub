import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getCtx, requireParent } from "@/server/auth";
import { importNextBatch } from "@/server/google";
import { assertSameOrigin, HttpError, readJson, route } from "@/server/http";

export const maxDuration = 30;

export const POST = route(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const ctx = requireParent(await getCtx(db, req));
  const body = await readJson(req);
  if (typeof body.id !== "string") throw new HttpError(400, "Missing import.");
  return NextResponse.json(await importNextBatch(db, ctx.familyId, body.id));
});
