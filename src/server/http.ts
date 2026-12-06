import { NextRequest, NextResponse } from "next/server";

/** An error with an HTTP status and a message that is safe to show the person. */
export class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

export const clientIp = (req: NextRequest) =>
  req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";

/** Rejects requests that came from another website (a basic guard on top of SameSite cookies). */
export function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, "Bad request origin.");
  }
  if (host && originHost !== host) throw new HttpError(403, "Bad request origin.");
}

/** Reads a JSON body, treating anything unreadable as an empty object. */
export async function readJson<T = Record<string, unknown>>(req: NextRequest): Promise<T> {
  return (await req.json().catch(() => ({}))) as T;
}

/** Wraps a route so thrown HttpErrors become tidy JSON errors, and anything unexpected is a plain 500. */
export function route(fn: (req: NextRequest, params?: unknown) => Promise<NextResponse>) {
  return async (req: NextRequest, ctx?: unknown) => {
    try {
      const res = await fn(req, ctx);
      // Everything here is private, per-family data: never let a browser or CDN reuse an old answer.
      if (!res.headers.has("Cache-Control")) res.headers.set("Cache-Control", "private, no-store");
      return res;
    } catch (e) {
      if (e instanceof HttpError) {
        return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status });
      }
      console.error("Unexpected error:", e);
      return NextResponse.json({ error: "Something went wrong on the server." }, { status: 500 });
    }
  };
}
