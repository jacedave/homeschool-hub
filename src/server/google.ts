import { and, eq, lt } from "drizzle-orm";
import { NextRequest } from "next/server";
import { type Db, schema } from "@/db";
import { HttpError } from "./http";
import { saveFramePhoto } from "./pictures";

/**
 * Importing photos from Google Photos with Google's Picker: the parent signs in to Google, picks photos in the
 * Google Photos app or website, and we copy those photos into the family's own photo frame storage.
 * (Google no longer lets apps browse a library or follow a shared album, and the download links it hands out
 * only last an hour, so a copy is the only way. To add more later, pick again.)
 */

export const GOOGLE_SCOPE = "https://www.googleapis.com/auth/photospicker.mediaitems.readonly";
const PICKER = "https://photospicker.googleapis.com/v1";
/** How many photos one import may bring over. */
export const MAX_PICK = 100;
/** Photos copied per request, so each request stays quick. */
const BATCH = 4;

export const googleConfigured = () => !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;

/** The address of this app, as Google should send people back to it. */
export function appOrigin(req: NextRequest): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const proto = req.headers.get("x-forwarded-proto") ?? (req.nextUrl.hostname === "localhost" ? "http" : "https");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  return `${proto}://${host}`;
}

export const redirectUri = (req: NextRequest) => `${appOrigin(req)}/api/google/callback`;

export function authUrl(req: NextRequest, state: string): string {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID as string,
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: GOOGLE_SCOPE,
    state,
    access_type: "online",
    prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function googleFetch<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init?.headers }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new HttpError(res.status === 401 || res.status === 403 ? 401 : 502, `Google Photos said no (${res.status}). ${res.status === 401 ? "Start the import again." : ""}`.trim(), { detail: detail.slice(0, 200) });
  }
  return (res.status === 204 ? {} : await res.json()) as T;
}

/** Turns the one-time code from Google's sign-in page into an access token. */
export async function exchangeCode(req: NextRequest, code: string): Promise<{ accessToken: string; expiresIn: number }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID as string,
      client_secret: process.env.GOOGLE_CLIENT_SECRET as string,
      redirect_uri: redirectUri(req),
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!res.ok || !data.access_token) throw new HttpError(502, "Google didn't accept the sign-in. Try again.");
  return { accessToken: data.access_token, expiresIn: data.expires_in ?? 3600 };
}

/** Starts a picking session and remembers it for the family. */
export async function createImport(db: Db, familyId: string, accessToken: string, expiresIn: number): Promise<string> {
  // Tidy up old attempts first.
  await db.delete(schema.googleImports).where(and(eq(schema.googleImports.familyId, familyId), lt(schema.googleImports.expiresAt, Date.now())));
  const session = await googleFetch<{ id: string; pickerUri: string }>(`${PICKER}/sessions`, accessToken, {
    method: "POST",
    body: JSON.stringify({ pickingConfig: { maxItemCount: String(MAX_PICK) } }),
  });
  const [row] = await db
    .insert(schema.googleImports)
    .values({
      familyId,
      accessToken,
      pickerSessionId: session.id,
      pickerUri: session.pickerUri,
      status: "picking",
      expiresAt: Date.now() + Math.min(expiresIn, 3300) * 1000, // Google's links last an hour
    })
    .returning({ id: schema.googleImports.id });
  return row.id;
}

interface PickedItem {
  id: string;
  baseUrl: string;
  mimeType: string;
}

async function getImport(db: Db, familyId: string, id: string) {
  const [row] = await db
    .select()
    .from(schema.googleImports)
    .where(and(eq(schema.googleImports.id, id), eq(schema.googleImports.familyId, familyId)))
    .limit(1);
  if (!row) throw new HttpError(404, "That import wasn't found. Start again.");
  if (row.expiresAt < Date.now() && row.status !== "done") {
    await db.update(schema.googleImports).set({ status: "failed", message: "It took too long. Start again." }).where(eq(schema.googleImports.id, row.id));
    throw new HttpError(410, "That import timed out. Start again.");
  }
  return row;
}

const report = (row: typeof schema.googleImports.$inferSelect, total = 0) => ({
  status: row.status,
  pickerUri: row.pickerUri ? `${row.pickerUri.replace(/\/$/, "")}/autoclose` : null,
  total,
  done: row.cursor,
  imported: row.imported,
  message: row.message,
});

/** Checks whether the person has finished picking. If so, gets the list of picked photos ready to copy. */
export async function importStatus(db: Db, familyId: string, id: string) {
  let row = await getImport(db, familyId, id);
  if (row.status === "picking" && row.pickerSessionId) {
    const session = await googleFetch<{ mediaItemsSet?: boolean }>(`${PICKER}/sessions/${row.pickerSessionId}`, row.accessToken);
    if (session.mediaItemsSet) {
      const items: PickedItem[] = [];
      let pageToken = "";
      do {
        const q = new URLSearchParams({ sessionId: row.pickerSessionId, pageSize: "100", ...(pageToken ? { pageToken } : {}) });
        const page = await googleFetch<{ mediaItems?: { id: string; mediaFile?: { baseUrl?: string; mimeType?: string } }[]; nextPageToken?: string }>(`${PICKER}/mediaItems?${q}`, row.accessToken);
        for (const m of page.mediaItems ?? []) {
          // Only photos are used (not videos).
          if (m.mediaFile?.baseUrl && m.mediaFile.mimeType?.startsWith("image/")) items.push({ id: m.id, baseUrl: m.mediaFile.baseUrl, mimeType: m.mediaFile.mimeType });
        }
        pageToken = page.nextPageToken ?? "";
      } while (pageToken && items.length < MAX_PICK);
      [row] = await db
        .update(schema.googleImports)
        .set({ status: items.length ? "importing" : "done", itemsJson: JSON.stringify(items.slice(0, MAX_PICK)), cursor: 0, message: items.length ? null : "No photos were picked." })
        .where(eq(schema.googleImports.id, row.id))
        .returning();
    }
  }
  const total = row.itemsJson ? (JSON.parse(row.itemsJson) as PickedItem[]).length : 0;
  return report(row, total);
}

/** Copies the next few picked photos into the photo frame. Call it again until it says it's done. */
export async function importNextBatch(db: Db, familyId: string, id: string) {
  let row = await getImport(db, familyId, id);
  if (row.status !== "importing" || !row.itemsJson) return report(row, row.itemsJson ? (JSON.parse(row.itemsJson) as PickedItem[]).length : 0);
  const items = JSON.parse(row.itemsJson) as PickedItem[];
  const batch = items.slice(row.cursor, row.cursor + BATCH);
  let imported = row.imported;
  let message: string | null = row.message;

  for (const item of batch) {
    try {
      // The size is limited so photos stay small. The download needs the same sign-in as everything else.
      const res = await fetch(`${item.baseUrl}=w1600-h1200`, { headers: { Authorization: `Bearer ${row.accessToken}` }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await saveFramePhoto(db, familyId, Buffer.from(await res.arrayBuffer()), "google");
      imported += 1;
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) {
        message = e.message; // the photo frame is full: stop here
        row = { ...row, cursor: items.length };
        break;
      }
      message = "Some photos couldn't be copied.";
    }
  }
  const cursor = Math.min(items.length, row.cursor + BATCH);
  const finished = cursor >= items.length;
  const [updated] = await db
    .update(schema.googleImports)
    .set({ cursor: finished ? items.length : cursor, imported, message, ...(finished ? { status: "done" as const, accessToken: "" } : {}) })
    .where(eq(schema.googleImports.id, row.id))
    .returning();

  if (finished && row.pickerSessionId && row.accessToken) {
    // Good manners: tell Google we're finished with the session. (Failing to isn't a problem.)
    fetch(`${PICKER}/sessions/${row.pickerSessionId}`, { method: "DELETE", headers: { Authorization: `Bearer ${row.accessToken}` } }).catch(() => {});
  }
  return report(updated, items.length);
}
