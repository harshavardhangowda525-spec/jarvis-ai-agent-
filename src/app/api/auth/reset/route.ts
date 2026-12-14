import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/jwt";
import { GATE_COOKIE, GATE_DEVICE_COOKIE } from "@/lib/gate/token";

export const dynamic = "force-dynamic";

/**
 * A sign-in this database doesn't know (e.g. after moving JARVIS to a new database): forget it in this
 * browser — the session, the unlock and the "face set up here" marks — and go to sign in / sign up.
 */
export async function GET(req: Request) {
  const to = new URL(new URL(req.url).searchParams.get("to") === "signup" ? "/signup" : "/login", req.url);
  const res = NextResponse.redirect(to);
  for (const name of [SESSION_COOKIE, GATE_COOKIE, GATE_DEVICE_COOKIE]) res.cookies.set(name, "", { path: "/", maxAge: 0 });
  return res;
}
