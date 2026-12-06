import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { NextRequest } from "next/server";
import { getClient, getDb, schema, type Db } from "@/db";
import { createFamily } from "./accounts";
import { readSigned, signValue } from "./auth";
import { authUrl, createImport, exchangeCode, importNextBatch, importStatus } from "./google";
import { buildHub } from "./hub";
import { saveFramePhoto, sniffImage } from "./pictures";
import { HttpError } from "./http";

process.env.TURSO_DATABASE_URL = `file:./data/test-google-${process.pid}.db`;
process.env.GOOGLE_CLIENT_ID = "client-id";
process.env.GOOGLE_CLIENT_SECRET = "client-secret";

let db: Db;
const realFetch = globalThis.fetch;
const FAKE_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]);

before(async () => {
  db = getDb();
  await migrate(db, { migrationsFolder: "./drizzle" });
});
afterEach(() => {
  globalThis.fetch = realFetch;
});
after(async () => {
  getClient().close();
  const { rmSync } = await import("node:fs");
  rmSync(`./data/test-google-${process.pid}.db`, { force: true });
});

/** A pretend Google: records what it was asked and answers the way Google's documentation says it does. */
function fakeGoogle(opts: { photos: number; pickedAfterPolls?: number; denySecond?: boolean }) {
  const calls: { url: string; method: string; auth: string | null; body?: string }[] = [];
  let polls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method ?? "GET", auth: headers.get("authorization"), body: typeof init?.body === "string" ? init.body : init?.body?.toString() });
    const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
    if (url === "https://oauth2.googleapis.com/token") return json({ access_token: "tok-123", expires_in: 3599 });
    if (url === "https://photospicker.googleapis.com/v1/sessions" && init?.method === "POST") return json({ id: "sess-1", pickerUri: "https://photos.google.com/picker/abc", pollingConfig: { pollInterval: "3s" } });
    if (url.startsWith("https://photospicker.googleapis.com/v1/sessions/sess-1") && (init?.method ?? "GET") === "GET") {
      polls += 1;
      return json({ id: "sess-1", mediaItemsSet: polls > (opts.pickedAfterPolls ?? 0) });
    }
    if (url.startsWith("https://photospicker.googleapis.com/v1/mediaItems")) {
      const items = Array.from({ length: opts.photos }, (_, i) => ({ id: `m${i}`, type: "PHOTO", mediaFile: { baseUrl: `https://lh3.googleusercontent.com/base${i}`, mimeType: "image/jpeg" } }));
      items.push({ id: "vid", type: "VIDEO", mediaFile: { baseUrl: "https://lh3.googleusercontent.com/video", mimeType: "video/mp4" } });
      return json({ mediaItems: items });
    }
    if (url.startsWith("https://lh3.googleusercontent.com/base")) {
      if (opts.denySecond && url.includes("base1")) return new Response("no", { status: 500 });
      return new Response(new Uint8Array(FAKE_JPEG), { headers: { "Content-Type": "image/jpeg" } });
    }
    if (url.includes("/sessions/sess-1") && init?.method === "DELETE") return new Response(null, { status: 204 });
    return json({ error: "unexpected " + url }, 404);
  }) as typeof fetch;
  return calls;
}

const req = () => new NextRequest("http://localhost:3000/api/google/start", { headers: { host: "localhost:3000" } });
let n = 0;
const newFamily = async () => (await createFamily(db, { email: `g${++n}@example.com`, password: "password123", name: "M", familyName: "G", pin: "1234" })).familyId;

describe("signed values", () => {
  it("accepts what we signed and rejects anything changed", () => {
    const token = signValue("fam.nonce.123");
    assert.equal(readSigned(token), "fam.nonce.123");
    assert.equal(readSigned(token.replace("fam", "evil")), null);
    assert.equal(readSigned("nonsense"), null);
  });
  it("recognizes real image types by their first bytes", () => {
    assert.equal(sniffImage(FAKE_JPEG), "image/jpeg");
    assert.equal(sniffImage(Buffer.from("<html>not an image at all</html>")), null);
  });
});

describe("importing photos picked in Google Photos", () => {
  it("builds the sign-in address with the right scope, redirect and state", () => {
    const url = new URL(authUrl(req(), "STATE"));
    assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(url.searchParams.get("scope"), "https://www.googleapis.com/auth/photospicker.mediaitems.readonly");
    assert.equal(url.searchParams.get("redirect_uri"), "http://localhost:3000/api/google/callback");
    assert.equal(url.searchParams.get("state"), "STATE");
  });

  it("walks through sign-in, picking, and copying every picked photo (skipping videos)", async () => {
    const calls = fakeGoogle({ photos: 6, pickedAfterPolls: 1 });
    const familyId = await newFamily();
    const { accessToken, expiresIn } = await exchangeCode(req(), "auth-code");
    assert.equal(accessToken, "tok-123");
    const id = await createImport(db, familyId, accessToken, expiresIn);

    let s = await importStatus(db, familyId, id); // still picking
    assert.equal(s.status, "picking");
    assert.equal(s.pickerUri, "https://photos.google.com/picker/abc/autoclose");
    s = await importStatus(db, familyId, id); // now they've picked
    assert.equal(s.status, "importing");
    assert.equal(s.total, 6); // the video was left out

    let steps = 0;
    while (s.status === "importing" && steps++ < 10) s = await importNextBatch(db, familyId, id);
    assert.equal(s.status, "done");
    assert.equal(s.imported, 6);
    assert.ok(steps <= 2, "copied a few at a time");
    assert.equal((await buildHub(db, { familyId, level: "device", deviceId: "d" })).frame.length, 6);

    // every Google request carried the bearer token, and the downloads asked for a limited size
    assert.ok(calls.filter((c) => c.url.includes("googleapis.com/v1") || c.url.includes("googleusercontent")).every((c) => c.auth === "Bearer tok-123"));
    assert.ok(calls.some((c) => c.url.endsWith("base0=w1600-h1200")));
    assert.ok(calls.some((c) => c.method === "DELETE")); // the session was cleaned up
    const [row] = await db.select().from(schema.googleImports).where(eq(schema.googleImports.id, id));
    assert.equal(row.accessToken, ""); // the token isn't kept once it's done
  });

  it("carries on when one photo fails to download", async () => {
    fakeGoogle({ photos: 3, denySecond: true });
    const familyId = await newFamily();
    const id = await createImport(db, familyId, "tok-123", 3599);
    let s = await importStatus(db, familyId, id);
    while (s.status === "importing") s = await importNextBatch(db, familyId, id);
    assert.equal(s.imported, 2);
    assert.match(String(s.message), /couldn't be copied/);
  });

  it("keeps imports private to their family", async () => {
    fakeGoogle({ photos: 1 });
    const a = await newFamily();
    const b = await newFamily();
    const id = await createImport(db, a, "tok-123", 3599);
    await assert.rejects(importStatus(db, b, id), (e: unknown) => e instanceof HttpError && e.status === 404);
  });

  it("stops copying when the photo frame is full", async () => {
    const familyId = await newFamily();
    for (let i = 0; i < 300; i++) await db.insert(schema.images).values({ familyId, kind: "frame", source: "upload", mime: "image/jpeg", data: FAKE_JPEG, bytes: 10 });
    await assert.rejects(saveFramePhoto(db, familyId, FAKE_JPEG, "upload"), (e: unknown) => e instanceof HttpError && e.status === 409);
  });
});
