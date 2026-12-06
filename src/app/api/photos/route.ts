import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getCtx, requireParent } from "@/server/auth";
import { assertSameOrigin, HttpError, route } from "@/server/http";
import { saveFramePhoto } from "@/server/pictures";

/** Adds a photo to the photo frame. The browser shrinks it first. */
export const POST = route(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const ctx = requireParent(await getCtx(db, req));
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "No photo was sent.");
  const id = await saveFramePhoto(db, ctx.familyId, Buffer.from(await file.arrayBuffer()), "upload");
  return NextResponse.json({ id });
});
