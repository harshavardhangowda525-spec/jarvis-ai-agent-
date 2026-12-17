import { getCurrentUser } from "@/lib/auth/session";
import { callback, connect, review, tableReview, confirm } from "@/lib/swiggy";
import { rateLimit } from "@/lib/api";

export const dynamic = "force-dynamic";
const origin = new URL(callback).origin;
const headers = {"Cache-Control":"no-store","Referrer-Policy":"same-origin","Content-Security-Policy":"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
async function actor(req:Request) {
  const user = await getCurrentUser();
  if (!user || req.headers.get("host")!==new URL(callback).host || !rateLimit("swiggy:"+user.id,20,60000).allowed) throw new Error();
  return user.id;
}
export async function GET(req:Request) {
  try {
    const uid = await actor(req);
    const q = new URL(req.url).searchParams;
    const domain = q.get("review");
    if (domain==="food" || domain==="im" || domain==="dineout") {
      const {summary,nonce} = domain==="dineout" ? tableReview(uid) : await review(uid,domain,q.get("addressId") || "");
      const safe = summary.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
      return new Response(`<!doctype html><meta charset="utf-8"><title>Review Swiggy order</title>
        <h1>Review your ${domain==="dineout"?"free table reservation":"cash on delivery order"}</h1><pre>${safe}</pre>
        <form method="post" action="/api/swiggy"><input type="hidden" name="nonce" value="${nonce}">
        <button name="decision" value="place">${domain==="dineout"?"Confirm free reservation":"Confirm and place this order"}</button></form>`,
        {headers:{...headers,"Content-Type":"text/html; charset=utf-8"}});
    }
    if (q.has("error") || domain) throw new Error();
    const url = await connect(uid,q.get("code"),q.get("state"));
    return url ? new Response(null,{status:302,headers:{...headers,Location:url}}) :
      new Response(null,{status:303,headers:{...headers,Location:origin+"/dashboard/settings?integration=swiggy&connected=1#integrations"}});
  } catch { return new Response("Sign in locally and check authorization, cash availability and address.",{status:400,headers}); }
}
export async function POST(req:Request) {
  try {
    if (req.headers.get("origin")!==origin) throw new Error();
    const uid = await actor(req);
    const form = await req.formData();
    if (form.get("decision")!=="place") throw new Error();
    return Response.json(await confirm(uid,String(form.get("nonce"))),{headers});
  } catch { return new Response("Unconfirmed. Check Swiggy orders or bookings before retrying.",{status:409,headers}); }
}
