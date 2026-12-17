import { relaySpotify } from "@/lib/integrations/spotify-auth";
export const dynamic = "force-dynamic";
export function GET(req:Request) {
  if (req.headers.get("host")!=="127.0.0.1:3000") return new Response(null,{status:400});
  return relaySpotify(new URL(req.url).searchParams);
}
