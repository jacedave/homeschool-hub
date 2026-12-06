import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { and, eq, gt } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { promisify } from "util";
import { type Db, schema } from "@/db";
import { HttpError } from "./http";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

/* ------------------------------------------------------------------ */
/* Passwords and PINs                                                  */
/* ------------------------------------------------------------------ */

/** Hashes a password or PIN with scrypt, a salt, and the work factor stored alongside, so it can be raised later. */
export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(secret, salt, 32);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifySecret(secret: string, stored: string): Promise<boolean> {
  const [kind, saltB64, hashB64] = stored.split("$");
  if (kind !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(secret, Buffer.from(saltB64, "base64"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 200;
export const validPin = (p: string) => /^\d{4,8}$/.test(p);

/* ------------------------------------------------------------------ */
/* Tokens, cookies and signing                                         */
/* ------------------------------------------------------------------ */

export const randomToken = () => randomBytes(32).toString("base64url");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** The key used to sign the short "parent mode" cookie. Production must set AUTH_SECRET. */
function secretKey(): string {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET is not set (or is too short). Add a long random string to the environment variables.");
  }
  return "development-only-secret-do-not-use-in-production";
}

const hmac = (data: string) => createHmac("sha256", secretKey()).update(data).digest("base64url");

/** A value with a signature attached, so it can be sent through the browser and checked when it comes back. */
export const signValue = (payload: string) => `${payload}.${hmac(`sig|${payload}`)}`;
export function readSigned(token: string): string | null {
  const i = token.lastIndexOf(".");
  if (i < 0) return null;
  const payload = token.slice(0, i);
  const good = hmac(`sig|${payload}`);
  const sig = token.slice(i + 1);
  return sig.length === good.length && timingSafeEqual(Buffer.from(sig), Buffer.from(good)) ? payload : null;
}

export const COOKIE = { session: "hub_session", device: "hub_device", parent: "hub_parent" } as const;

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const DEVICE_MS = 365 * 24 * 60 * 60 * 1000;
/** How long "parent mode" lasts on a shared device after the PIN is entered (it renews while it's being used). */
export const PARENT_MODE_MS = 5 * 60 * 1000;

function cookieOptions(maxAgeMs: number) {
  return { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: Math.floor(maxAgeMs / 1000) };
}

/* ------------------------------------------------------------------ */
/* Who is making this request?                                         */
/* ------------------------------------------------------------------ */

export type Level = "device" | "parent";

export interface Ctx {
  familyId: string;
  level: Level;
  /** Set for signed-in parents. */
  userId?: string;
  /** Set for shared devices. */
  deviceId?: string;
  /** For a shared device in parent mode: when that ends. */
  parentUntil?: number;
  /** A new "parent mode" cookie to send back, to keep it from running out while in use. */
  renewParentCookie?: string;
}

function parentCookieValue(deviceId: string, familyId: string, exp: number) {
  return `${exp}.${hmac(`parent|${deviceId}|${familyId}|${exp}`)}`;
}

/** Works out the family and permission level from the request's cookies. Returns null if not signed in or paired. */
export async function getCtx(db: Db, req: NextRequest): Promise<Ctx | null> {
  const now = Date.now();

  const session = req.cookies.get(COOKIE.session)?.value;
  if (session) {
    const [row] = await db
      .select({ userId: schema.sessions.userId, familyId: schema.sessions.familyId, expiresAt: schema.sessions.expiresAt })
      .from(schema.sessions)
      .where(and(eq(schema.sessions.tokenHash, sha256(session)), gt(schema.sessions.expiresAt, now)))
      .limit(1);
    if (row) return { familyId: row.familyId, level: "parent", userId: row.userId };
  }

  const device = req.cookies.get(COOKIE.device)?.value;
  if (device) {
    const [row] = await db
      .select({ id: schema.devices.id, familyId: schema.devices.familyId, lastSeenAt: schema.devices.lastSeenAt })
      .from(schema.devices)
      .where(eq(schema.devices.tokenHash, sha256(device)))
      .limit(1);
    if (row) {
      // Note when the device was last used, but only occasionally so reads stay cheap.
      if (!row.lastSeenAt || now - row.lastSeenAt > 60 * 60 * 1000) {
        await db.update(schema.devices).set({ lastSeenAt: now }).where(eq(schema.devices.id, row.id));
      }
      const ctx: Ctx = { familyId: row.familyId, level: "device", deviceId: row.id };
      const pc = req.cookies.get(COOKIE.parent)?.value;
      if (pc) {
        const [expStr, sig] = pc.split(".");
        const exp = Number(expStr);
        const good = hmac(`parent|${row.id}|${row.familyId}|${exp}`);
        if (exp > now && sig && sig.length === good.length && timingSafeEqual(Buffer.from(sig), Buffer.from(good))) {
          ctx.level = "parent";
          ctx.parentUntil = exp;
          // Offer a renewed cookie. Only actions (not background refreshes) pass it on, so an idle screen still locks.
          if (exp - now < PARENT_MODE_MS - 60 * 1000) {
            ctx.renewParentCookie = parentCookieValue(row.id, row.familyId, now + PARENT_MODE_MS);
          }
        }
      }
      return ctx;
    }
  }
  return null;
}

export function requireCtx(ctx: Ctx | null): Ctx {
  if (!ctx) throw new HttpError(401, "Please sign in or connect this device.", { reason: "signed-out" });
  return ctx;
}

export function requireParent(ctx: Ctx | null): Ctx {
  const c = requireCtx(ctx);
  if (c.level !== "parent") throw new HttpError(403, "This needs the parent PIN.", { reason: "parent-only" });
  return c;
}

/** Adds any cookie changes (like renewing parent mode) to a response. */
export function withCtxCookies(res: NextResponse, ctx: Ctx | null): NextResponse {
  if (ctx?.renewParentCookie) res.cookies.set(COOKIE.parent, ctx.renewParentCookie, cookieOptions(PARENT_MODE_MS));
  return res;
}

/* ------------------------------------------------------------------ */
/* Sessions, devices and pairing                                       */
/* ------------------------------------------------------------------ */

export async function createSession(db: Db, userId: string, familyId: string): Promise<string> {
  const token = randomToken();
  await db.insert(schema.sessions).values({ tokenHash: sha256(token), userId, familyId, expiresAt: Date.now() + SESSION_MS });
  return token;
}

export function setSessionCookie(res: NextResponse, token: string) {
  res.cookies.set(COOKIE.session, token, cookieOptions(SESSION_MS));
}

export async function destroySession(db: Db, token: string | undefined) {
  if (token) await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(token)));
}

export function clearAuthCookies(res: NextResponse) {
  for (const name of [COOKIE.session, COOKIE.parent]) res.cookies.set(name, "", { ...cookieOptions(0), maxAge: 0 });
}

/** Letters and numbers that can't be mistaken for each other (no 0/O or 1/I). */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export async function createPairingCode(db: Db, familyId: string): Promise<{ code: string; expiresAt: number }> {
  let code = "";
  const bytes = randomBytes(6);
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  const expiresAt = Date.now() + 15 * 60 * 1000;
  await db.insert(schema.pairingCodes).values({ codeHash: sha256(code), familyId, expiresAt });
  return { code, expiresAt };
}

export const normalizeCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Turns a pairing code into a connected device. The code works once. */
export async function claimPairingCode(db: Db, rawCode: string, deviceName: string): Promise<{ token: string; deviceId: string } | null> {
  const hash = sha256(normalizeCode(rawCode));
  const [row] = await db.select().from(schema.pairingCodes).where(eq(schema.pairingCodes.codeHash, hash)).limit(1);
  if (!row) return null;
  await db.delete(schema.pairingCodes).where(eq(schema.pairingCodes.codeHash, hash));
  if (row.expiresAt < Date.now()) return null;
  const token = randomToken();
  const [device] = await db
    .insert(schema.devices)
    .values({ familyId: row.familyId, name: deviceName.trim().slice(0, 60) || "Shared screen", tokenHash: sha256(token), lastSeenAt: Date.now() })
    .returning({ id: schema.devices.id });
  return { token, deviceId: device.id };
}

export function setDeviceCookie(res: NextResponse, token: string) {
  res.cookies.set(COOKIE.device, token, cookieOptions(DEVICE_MS));
}

export function setParentModeCookie(res: NextResponse, deviceId: string, familyId: string, exp: number) {
  res.cookies.set(COOKIE.parent, parentCookieValue(deviceId, familyId, exp), cookieOptions(PARENT_MODE_MS));
}

/* ------------------------------------------------------------------ */
/* Slowing down guessing                                               */
/* ------------------------------------------------------------------ */

export interface Policy {
  /** Wrong tries allowed before each lockout. */
  maxFails: number;
  /** The first lockout. Each later one doubles, up to `maxLockMs`. */
  baseLockMs: number;
  maxLockMs: number;
  /** Old failures are forgotten after this long without a new one. */
  forgetMs: number;
}

export const POLICIES = {
  /** The parent PIN on a shared screen. Never locks for good, but guessing it gets slow quickly. */
  pin: { maxFails: 5, baseLockMs: 60_000, maxLockMs: 15 * 60_000, forgetMs: 60 * 60_000 },
  login: { maxFails: 5, baseLockMs: 60_000, maxLockMs: 15 * 60_000, forgetMs: 60 * 60_000 },
  pairing: { maxFails: 5, baseLockMs: 5 * 60_000, maxLockMs: 60 * 60_000, forgetMs: 60 * 60_000 },
  signup: { maxFails: 10, baseLockMs: 60 * 60_000, maxLockMs: 60 * 60_000, forgetMs: 60 * 60_000 },
} satisfies Record<string, Policy>;

/** How long (ms) this key is still locked for, or 0. */
export async function lockedFor(db: Db, key: string): Promise<number> {
  const [row] = await db.select().from(schema.throttle).where(eq(schema.throttle.key, key)).limit(1);
  return row && row.lockedUntil > Date.now() ? row.lockedUntil - Date.now() : 0;
}

/** Records a failed try (or, for signups, any try). Returns the lockout that now applies and how many tries are left. */
export async function recordFailure(db: Db, key: string, policy: Policy): Promise<{ lockedMs: number; triesLeft: number }> {
  const now = Date.now();
  const [row] = await db.select().from(schema.throttle).where(eq(schema.throttle.key, key)).limit(1);
  let count = row && now - row.updatedAt <= policy.forgetMs ? row.count : 0;
  count += 1;
  let lockedMs = 0;
  if (count % policy.maxFails === 0) {
    lockedMs = Math.min(policy.maxLockMs, policy.baseLockMs * 2 ** (count / policy.maxFails - 1));
  }
  const lockedUntil = lockedMs ? now + lockedMs : row?.lockedUntil && row.lockedUntil > now ? row.lockedUntil : 0;
  if (row) await db.update(schema.throttle).set({ count, lockedUntil, updatedAt: now }).where(eq(schema.throttle.key, key));
  else await db.insert(schema.throttle).values({ key, count, lockedUntil, updatedAt: now });
  return { lockedMs, triesLeft: lockedMs ? 0 : policy.maxFails - (count % policy.maxFails) };
}

export async function clearFailures(db: Db, key: string) {
  await db.delete(schema.throttle).where(eq(schema.throttle.key, key));
}

export const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60_000));

/** Throws a 429 if this key is locked. */
export async function assertNotLocked(db: Db, key: string, what: string) {
  const ms = await lockedFor(db, key);
  if (ms > 0) throw new HttpError(429, `Too many wrong tries. ${what} Try again in about ${minutes(ms)} minute${minutes(ms) === 1 ? "" : "s"}.`, { lockedMinutes: minutes(ms) });
}
