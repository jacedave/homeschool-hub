import { NextResponse } from "next/server";

/** Public settings the welcome screen needs. */
export const GET = async () =>
  NextResponse.json({ signupCodeRequired: !!process.env.SIGNUP_CODE });

export const dynamic = "force-dynamic";
