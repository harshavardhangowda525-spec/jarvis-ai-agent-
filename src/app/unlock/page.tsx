import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BiometricGate } from "@/components/gate/biometric-gate";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/jwt";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JARVIS · Authentication" };

/** Same-site paths only. */
function safeNext(raw: string | string[] | undefined): string {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") && !v.startsWith("/unlock") ? v : "/dashboard";
}

/** The biometric gate in front of JARVIS (see middleware.ts for where it's enforced). */
export default async function UnlockPage({ searchParams }: { searchParams: { next?: string | string[] } }) {
  // signed in with an account the database doesn't have (JARVIS moved to a new database): clear it and sign up / in
  // (only when the database answered "no such session" — never just because it's briefly unreachable)
  const token = cookies().get(SESSION_COOKIE)?.value;
  const claims = token ? await verifySession(token).catch(() => null) : null;
  if (claims) {
    let known = true;
    try { known = !!(await getDb().session.findUnique({ where: { tokenId: claims.jti }, select: { id: true } })); }
    catch { known = true; /* database unreachable: don't sign anyone out */ }
    if (!known) redirect("/api/auth/reset?to=signup");
  }
  return <BiometricGate next={safeNext(searchParams.next)} />;
}
