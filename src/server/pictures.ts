import { and, count, eq, sum } from "drizzle-orm";
import { type Db, schema } from "@/db";
import { HttpError } from "./http";

/** Pictures live in the database. These limits keep one family from using up everyone's space. */
export const MAX_FRAME_PHOTOS = 300;
export const MAX_FRAME_BYTES = 150 * 1024 * 1024;
const MAX_PHOTO_BYTES = 2.5 * 1024 * 1024;
const MAX_PICTURE_BYTES = 3 * 1024 * 1024;

/** Works out what a file really is from its first bytes (the browser's claim isn't trusted). */
export function sniffImage(bytes: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length > 12 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 12 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length > 12 && bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

/** Saves a photo for the photo frame, if the family has room. */
export async function saveFramePhoto(db: Db, familyId: string, bytes: Buffer, source: "upload" | "google"): Promise<string> {
  const mime = sniffImage(bytes);
  if (!mime) throw new HttpError(400, "That doesn't look like a photo (use JPEG, PNG or WebP).");
  if (bytes.length > MAX_PHOTO_BYTES) throw new HttpError(413, "That photo is too large. Photos are shrunk before they're sent, so try again.");

  const [usage] = await db
    .select({ n: count(), total: sum(schema.images.bytes) })
    .from(schema.images)
    .where(and(eq(schema.images.familyId, familyId), eq(schema.images.kind, "frame")));
  if (usage.n >= MAX_FRAME_PHOTOS || Number(usage.total ?? 0) + bytes.length > MAX_FRAME_BYTES) {
    throw new HttpError(409, "The photo frame is full. Remove some photos to add more.");
  }
  const [row] = await db
    .insert(schema.images)
    .values({ familyId, kind: "frame", source, mime, data: bytes, bytes: bytes.length })
    .returning({ id: schema.images.id });
  return row.id;
}

/**
 * Copies a picture chosen from Pixabay's search into our own storage (their rules don't allow linking to their
 * pictures permanently). Only Pixabay addresses are accepted.
 */
export async function savePixabayPicture(db: Db, familyId: string, url: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(400, "That picture address isn't valid.");
  }
  if (parsed.protocol !== "https:" || !(parsed.hostname === "pixabay.com" || parsed.hostname.endsWith(".pixabay.com"))) {
    throw new HttpError(400, "Pictures can only come from the picture search.");
  }
  const res = await fetch(parsed, { signal: AbortSignal.timeout(10_000), cache: "no-store" }).catch(() => null);
  if (!res || !res.ok) throw new HttpError(502, "Couldn't download that picture. Try another one.");
  const finalHost = new URL(res.url).hostname;
  if (!(finalHost === "pixabay.com" || finalHost.endsWith(".pixabay.com"))) throw new HttpError(400, "Pictures can only come from the picture search.");
  const bytes = Buffer.from(await res.arrayBuffer());
  const mime = sniffImage(bytes);
  if (!mime || bytes.length > MAX_PICTURE_BYTES) throw new HttpError(400, "That picture can't be used. Try another one.");
  const [row] = await db
    .insert(schema.images)
    .values({ familyId, kind: "picture", source: "pixabay", mime, data: bytes, bytes: bytes.length })
    .returning({ id: schema.images.id });
  return row.id;
}

/** Removes a task or reward picture once nothing uses it any more. */
export async function dropPictureIfUnused(db: Db, familyId: string, imageId: string | null | undefined) {
  if (!imageId) return;
  const [t] = await db.select({ id: schema.tasks.id }).from(schema.tasks).where(and(eq(schema.tasks.familyId, familyId), eq(schema.tasks.imageId, imageId))).limit(1);
  const [r] = await db.select({ id: schema.rewards.id }).from(schema.rewards).where(and(eq(schema.rewards.familyId, familyId), eq(schema.rewards.imageId, imageId))).limit(1);
  if (!t && !r) {
    await db.delete(schema.images).where(and(eq(schema.images.id, imageId), eq(schema.images.familyId, familyId), eq(schema.images.kind, "picture")));
  }
}

export const imageUrl = (id: string | null | undefined) => (id ? `/api/photos/${id}` : undefined);
