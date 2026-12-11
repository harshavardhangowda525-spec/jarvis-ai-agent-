import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { finishSpotify, outcome, stateCookie } from "@/lib/integrations/spotify-auth";
export const dynamic = "force-dynamic";
export async function GET(req:NextRequest) {
  try {
    const user=await getCurrentUser();
    if (!user || req.headers.get("host")!=="localhost:3000") return outcome("oauth_failed");
    await finishSpotify(user.id,req.nextUrl.searchParams.get("ticket")||"",req.cookies.get(stateCookie)?.value);
    const response=outcome();
    response.cookies.set(stateCookie,"",{path:"/api/auth/spotify",maxAge:0});
    return response;
  } catch { return outcome("oauth_failed"); }
}
