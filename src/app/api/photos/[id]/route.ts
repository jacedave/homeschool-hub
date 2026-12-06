import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { getCtx, requireCtx } from "@/server/auth";
import { HttpError, route } from "@/server/http";

/** A picture from the family's own storage (photo frame photos, and pictures on tasks and rewards). */
export const GET = route(async (req: NextRequest, params?: unknown) => {
  const db = getDb();
  const ctx = requireCtx(await getCtx(db, req));
  const id = (params as { params: { id: string } }).params.id;
  const [img] = await db
    .select({ mime: schema.images.mime, data: schema.images.data })
    .from(schema.images)
    .where(and(eq(schema.images.id, id), eq(schema.images.familyId, ctx.familyId)))
    .limit(1);
  if (!img) throw new HttpError(404, "Picture not found.");
  // A picture never changes once it's saved, so the device can keep it.
  return new NextResponse(new Uint8Array(img.data), {
    headers: { "Content-Type": img.mime, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
});

export const dynamic = "force-dynamic";
