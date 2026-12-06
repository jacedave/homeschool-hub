import { NextResponse } from "next/server";
import { COOKIE } from "@/server/auth";
import { assertSameOrigin, route } from "@/server/http";

/** Leaves parent mode on a shared screen right away. */
export const POST = route(async (req) => {
  assertSameOrigin(req);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE.parent, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  return res;
});
