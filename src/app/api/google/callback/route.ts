import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getCtx, readSigned, requireParent } from "@/server/auth";
import { appOrigin, createImport, exchangeCode } from "@/server/google";
import { HttpError, route } from "@/server/http";

/** Google sends the parent back here after they allow it. We start a picking session and send them to the Admin page. */
export const GET = route(async (req) => {
  const db = getDb();
  const origin = appOrigin(req);
  const back = (query: string) => {
    const res = NextResponse.redirect(`${origin}/admin?${query}`);
    res.cookies.set("hub_gstate", "", { path: "/", maxAge: 0 });
    return res;
  };
  try {
    const ctx = requireParent(await getCtx(db, req));
    const code = req.nextUrl.searchParams.get("code");
    if (req.nextUrl.searchParams.get("error") || !code) return back("googleError=" + encodeURIComponent("Google Photos wasn't allowed."));

    const [familyId, nonce, exp] = (readSigned(req.nextUrl.searchParams.get("state") ?? "") ?? "").split(".");
    if (familyId !== ctx.familyId || !nonce || nonce !== req.cookies.get("hub_gstate")?.value || Number(exp) < Date.now()) {
      throw new HttpError(400, "That sign-in link expired. Start again.");
    }
    const { accessToken, expiresIn } = await exchangeCode(req, code);
    const id = await createImport(db, ctx.familyId, accessToken, expiresIn);
    return back("googleImport=" + id);
  } catch (e) {
    return back("googleError=" + encodeURIComponent(e instanceof HttpError ? e.message : "Something went wrong with Google Photos."));
  }
});

export const dynamic = "force-dynamic";
