import "server-only";
import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { exchange, saveGrant } from "./grants";
import { spotifyRedirect } from "./providers";

type Pending = { uid:string; expires:number; browser:string; code?:string };
const globalAuth = globalThis as typeof globalThis & { jarvisSpotify?:Map<string,Pending> };
const pending = globalAuth.jarvisSpotify ??= new Map<string,Pending>();
const random = () => randomBytes(32).toString("base64url");
const headers = {"Cache-Control":"no-store","Referrer-Policy":"no-referrer"};
export const stateCookie = "jarvis_spotify_flow";
export function beginSpotify(uid:string) {
  for (const [key,v] of pending) if (v.expires<Date.now() || v.uid===uid) pending.delete(key);
  const state=random(), browser=random();
  pending.set(state,{uid,browser,expires:Date.now()+600000});
  const params = new URLSearchParams({client_id:process.env.SPOTIFY_CLIENT_ID!,response_type:"code",
    redirect_uri:spotifyRedirect,state,scope:"user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private playlist-read-collaborative user-read-private user-read-email streaming"});
  const response = NextResponse.redirect("https://accounts.spotify.com/authorize?"+params,{status:302,headers});
  response.cookies.set(stateCookie,browser,{httpOnly:true,sameSite:"lax",path:"/api/auth/spotify",maxAge:600});
  return response;
}
// The IP callback cannot receive localhost cookies. Hand back a single-use ticket,
// then authenticate the original browser and Jarvis session on localhost.
export function relaySpotify(q:URLSearchParams) {
  const state=q.get("state")||"", flow=pending.get(state), code=q.get("code");
  if (!flow || flow.code || flow.expires<=Date.now()) return outcome("oauth_failed");
  pending.delete(state);
  if (!code || q.has("error")) return outcome("denied");
  const ticket=random();
  pending.set(ticket,{...flow,code,expires:Date.now()+60000});
  return NextResponse.redirect("http://localhost:3000/api/auth/spotify/finish?ticket="+ticket,{status:302,headers});
}
export function outcome(error?:string) {
  return NextResponse.redirect("http://localhost:3000/dashboard/settings?integration=spotify&"+(error?"error="+error:"connected=1")+"#integrations",{status:303,headers});
}
export async function finishSpotify(uid:string,ticket:string,browser?:string) {
  const flow=pending.get(ticket);
  if (!flow?.code || flow.uid!==uid || flow.browser!==browser || flow.expires<=Date.now()) throw new Error("Invalid OAuth flow");
  pending.delete(ticket);
  const result=await exchange("spotify",{grant_type:"authorization_code",code:flow.code,redirect_uri:spotifyRedirect});
  await saveGrant(uid,"spotify",result,process.env.SPOTIFY_CLIENT_ID!);
}
