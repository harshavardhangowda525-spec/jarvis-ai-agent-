import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {createHash,randomUUID} from "node:crypto";
import {access,saveGrant} from "@/lib/integrations/grants";
import {beginSpotify,relaySpotify,finishSpotify,stateCookie} from "@/lib/integrations/spotify-auth";
import {connect,runSwiggy,review,confirm,sameAddress,methodNames,pickCash} from "@/lib/swiggy";
import {spotifyTool,wakeLaptopSpotify,playerWait} from "@/lib/tools/spotify";
playerWait.ms=0;
import {pickTools} from "@/lib/ai/tool-pick";
const db=vi.hoisted(()=>({findUnique:vi.fn(),upsert:vi.fn(),updateMany:vi.fn()}));
vi.mock("@/lib/db",()=>({getDb:()=>({integration:db})}));
const http=vi.fn();
let row:any,uid:string;
const grant={access_token:"test-access",refresh_token:"test-refresh",expires_in:3600};
const execute=(args:unknown)=>spotifyTool.execute(spotifyTool.schema.parse(args),{userId:uid,timezone:"Asia/Kolkata",activity:()=>{}});
beforeEach(()=>{
  uid=randomUUID();row=null;
  vi.stubEnv("SPOTIFY_CLIENT_ID","mock-id");vi.stubEnv("SPOTIFY_CLIENT_SECRET","mock-secret");
  vi.stubEnv("SPOTIFY_FAVORITE_PLAYLIST_ID","");
  vi.stubGlobal("fetch",http.mockReset());
  db.findUnique.mockImplementation(async()=>row);
  db.upsert.mockImplementation(async({create})=>row={...create,id:"row",updatedAt:new Date()});
  db.updateMany.mockImplementation(async({data})=>{row={...row,...data};return {count:1};});
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it("binds the Spotify IP callback to the initiating localhost browser and rejects replay",async()=>{
  const start=beginSpotify(uid);
  const url=new URL(start.headers.get("location")!);
  expect(url.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:3000/api/auth/spotify/callback");
  expect(url.href).not.toContain("mock-secret");
  const end=relaySpotify(new URLSearchParams({code:"example",state:url.searchParams.get("state")!}));
  const ticket=new URL(end.headers.get("location")!).searchParams.get("ticket")!;
  const cookie=start.cookies.get(stateCookie)!.value;
  await expect(finishSpotify(uid,ticket,"wrong")).rejects.toThrow();
  http.mockResolvedValueOnce(Response.json(grant));
  await finishSpotify(uid,ticket,cookie);
  expect(http.mock.calls[0][1].body.get("grant_type")).toBe("authorization_code");
  expect(JSON.stringify(row)).not.toMatch(/test-access|test-refresh/);
  await expect(finishSpotify(uid,ticket,cookie)).rejects.toThrow();
  expect(await access(uid,"spotify")).toBe("test-access");
});
it.each(["spotify","swiggy"] as const)("encrypts and coalesces refresh for %s",async provider=>{
  await saveGrant(uid,provider,{...grant,expires_in:1},"client");
  http.mockResolvedValueOnce(Response.json({access_token:"next",expires_in:3600}));
  expect(await Promise.all([access(uid,provider),access(uid,provider)])).toEqual(["next","next"]);
  expect(http).toHaveBeenCalledTimes(1);
  expect(await access(uid,provider)).toBe("next");
  row.status="disconnected";
  await expect(access(uid,provider)).rejects.toThrow(/Reconnect/);
});
it("routes music and commerce phrases through the compact tool picker",()=>{
  const list=[{name:"memory"},spotifyTool,{name:"swiggy"}];
  for(const phrase of ["play my favourite playlist","play this song","pause the music","resume playback","skip this song","increase the volume to 50%","play music on my laptop","what song is currently playing?"])
    expect(pickTools(list,phrase)).toContain(spotifyTool);
  expect(pickTools(list,"find groceries on Swiggy")).toContainEqual({name:"swiggy"});
});
it("uses PKCE, discovers four services, blocks direct orders, changed totals and replay",async()=>{
  let challenge="",total=100,orders=0;
  const seen=new Set();
  http.mockImplementation(async(url:string,init:RequestInit)=>{
    const b=JSON.parse(String(init.body));
    if (url.endsWith("/register")) return Response.json({client_id:"dynamic"});
    if (url.endsWith("/token")) {
      expect(createHash("sha256").update(b.code_verifier).digest("base64url")).toBe(challenge);
      return Response.json(grant);
    }
    const result=(data:unknown)=>Response.json({id:b.id,result:data});
    if (b.method==="initialize") return result({protocolVersion:b.params.protocolVersion});
    if (b.method==="notifications/initialized") return new Response(null,{status:202});
    if (b.method==="tools/list") {seen.add(url);return result({tools:["get_food_cart","get_addresses","place_food_order"].map(name=>({name}))});}
    if (b.params.name==="get_addresses") return result({structuredContent:{addresses:[{id:"a",addressLine:"Test street"}]}});
    if (b.params.name==="get_food_cart") return result({structuredContent:{addressId:"a",availablePaymentMethods:["Cash"],data:{items:[{name:"Test",quantity:1}],pricing:{to_pay:total}}}});
    if (b.params.name==="place_food_order") {orders++;return result({structuredContent:{mock:true}});}
    throw Error("Unexpected request");
  });
  const params=new URL((await connect(uid,null,null))!).searchParams;
  challenge=params.get("code_challenge")!;
  expect(params.get("code_challenge_method")).toBe("S256");
  await expect(connect("other","test",params.get("state"))).rejects.toThrow();
  await connect(uid,"test",params.get("state"));
  expect(seen.size).toBe(4);
  await expect(runSwiggy(uid,"food","place_food_order")).rejects.toThrow();
  const first=await review(uid,"food","a");total++;
  await expect(confirm(uid,first.nonce)).rejects.toThrow();
  expect(orders).toBe(0);
  const next=await review(uid,"food","a");
  await confirm(uid,next.nonce);
  await expect(confirm(uid,next.nonce)).rejects.toThrow();
  expect(orders).toBe(1);
});
it("Instamart: bare cart address id matches, cash comes from payment options, and checkout pays cash",async()=>{
  await saveGrant(uid,"swiggy",grant,"client");
  let placed:any=null;
  http.mockImplementation(async(url:string,init:RequestInit)=>{
    const b=JSON.parse(String(init.body));
    const result=(data:unknown)=>Response.json({id:b.id,result:data});
    if (b.method==="initialize") return result({protocolVersion:b.params.protocolVersion});
    if (b.method==="notifications/initialized") return new Response(null,{status:202});
    if (b.method==="tools/list") return result({tools:[{name:"get_cart"},{name:"get_payment_options"},
      {name:"checkout",inputSchema:{type:"object",properties:{addressId:{type:"string"},paymentMethod:{type:"string",enum:["COD","UPI"]}}}}]});
    if (b.params.name==="get_cart") return result({structuredContent:{cartTotalAmount:"₹171",
      billBreakdown:{toPay:{label:"To Pay",value:"₹171"},lineItems:[{label:"Item Total",value:"₹161.00"},{label:"Delivery Partner Fee",value:"FREE"}]},
      items:[{itemName:"Flyer",quantity:1,mrp:0,isInStockAndAvailable:true},{itemName:"MOOZ Butter",quantity:1,discountedFinalPrice:161,isInStockAndAvailable:true}],
      selectedAddressDetails:{id:"addr1",address:"Konanakunte",city:"Bengaluru"}}});
    if (b.params.name==="get_payment_options") return result({structuredContent:{paymentMethods:[{name:"UPI"},{name:"COD"}]}});
    if (b.params.name==="checkout") {placed=b.params.arguments;return result({structuredContent:{orderId:"9"}});}
    throw Error("Unexpected request");
  });
  const r=await review(uid,"im","addr1__suffix");
  expect(JSON.parse(r.summary)).toMatchObject({totalINR:"₹171",paymentMethod:"COD"});
  await confirm(uid,r.nonce);
  expect(placed).toEqual({addressId:"addr1__suffix",paymentMethod:"COD"});
});
it("never picks a non-cash method",()=>{
  expect(sameAddress("a","a__x")).toBe(true);
  expect(sameAddress("a","b__x")).toBe(false);
  expect(pickCash(methodNames({data:{options:[{id:"UPI"},{id:"CARD"}]}}))).toBeUndefined();
  expect(pickCash(methodNames(["upi","Cash on Delivery"]))).toBe("Cash on Delivery");
  expect(pickCash(methodNames({data:{paymentGroups:[{title:"Pay online",options:[{type:"UPI"}]},{options:[{paymentMethod:"COD",enabled:true}]}]}}))).toBe("COD");
  expect(pickCash(methodNames({options:[{type:"UPI"},{type:"COD",isAvailable:false}]}))).toBeUndefined();
  expect(pickCash(["Cash not available"])).toBeUndefined();
});
const device={name:"JARVIS",id:"D",type:"Computer",is_active:true,volume_percent:50};
it.each(["pause","resume","skip","volume","track","playlist","transfer","current"])("checks Spotify state for %s",async action=>{
  await saveGrant(uid,"spotify",grant,"client");
  let write="";
  http.mockImplementation(async(url:string,init:RequestInit)=>{
    if (init.method!=="GET") {write=url;return new Response(null,{status:204});}
    if (url.endsWith("/devices")) return Response.json({devices:[{...device,is_active:action!=="transfer"}]});
    if (url.endsWith("/me")) return Response.json({product:"premium"});
    if (url.includes("search?")) return Response.json({tracks:{items:[{uri:"spotify:track:x"}]}});
    if (url.includes("playlists?")) return Response.json({items:[{name:"Favourites",uri:"spotify:playlist:z"}]});
    return Response.json({device,is_playing:action!=="pause",context:{uri:"spotify:playlist:z"},item:{uri:write?"spotify:track:x":"old",name:"Example"}});
  });
  const {data}=await execute({action,volume:50,query:action==="track"?"Example":undefined,device:action==="transfer"?"laptop":undefined});
  if (action==="current") expect(data).toMatchObject({song:"Example"});
  else {expect(write).toContain("/me/player");expect(data).toMatchObject({verified:true});}
});
it("does not call an accepted but ineffective pause successful",async()=>{
  await saveGrant(uid,"spotify",grant,"client");
  http.mockImplementation(async(url:string,init:RequestInit)=>init.method==="PUT"?new Response(null,{status:204}):Response.json({devices:[device],device,is_playing:true}));
  await expect(execute({action:"pause"})).rejects.toThrow(/unconfirmed/);
});
it("honours rate limits, missing devices and Premium restrictions",async()=>{
  await saveGrant(uid,"spotify",grant,"client");
  http.mockImplementation(async()=>Response.json({devices:[]}));
  await expect(execute({action:"resume"})).rejects.toThrow(/music player isn.t on yet/);
  http.mockImplementation(async()=>Response.json({product:"free",devices:[device]}));
  await expect(execute({action:"resume"})).rejects.toThrow(/Premium/);
  http.mockResolvedValueOnce(new Response(null,{status:429,headers:{"Retry-After":"21"}}));
  await expect(execute({action:"current"})).rejects.toThrow(/21 seconds/);
});
it("no player: opens the Spotify app on the laptop and waits for it; an empty 200 reply is success",async()=>{
  let n=0;
  const list=async()=>(++n<3?[]:[{...device,id:"D2"}]) as never;
  expect((await wakeLaptopSpotify(list,()=>true,2000,5)).map(d=>d.id)).toEqual(["D2"]);
  expect(await wakeLaptopSpotify(list,()=>false,2000,5)).toEqual([]);
  await saveGrant(uid,"spotify",grant,"client");
  let skipped=false;
  http.mockImplementation(async(url:string,init:RequestInit={})=>{
    if (url.endsWith("/devices")) return Response.json({devices:[device]});
    if (url.endsWith("/me")) return Response.json({product:"premium"});
    if (url.includes("/next")) { skipped=true; return new Response("",{status:200}); }
    return Response.json({device,is_playing:true,item:{uri:skipped?"spotify:track:b":"spotify:track:a",name:"S"}});
  });
  expect((await execute({action:"skip"})).data).toMatchObject({verified:true});
});
it("with the dashboard closed, plays on the orb's own speaker (JARVIS Orb)",async()=>{
  await saveGrant(uid,"spotify",grant,"client");
  const orb={...device,id:"ORB",name:"JARVIS Orb",is_active:false};
  let played="";
  http.mockImplementation(async(url:string,init:RequestInit={})=>{
    if (url.endsWith("/devices")) return Response.json({devices:[orb,{...device,id:"PHONE",name:"Phone",type:"Smartphone",is_active:false}]});
    if (url.endsWith("/me")) return Response.json({product:"premium"});
    if (url.includes("search?")) return Response.json({tracks:{items:[{uri:"spotify:track:x"}]}});
    if (init.method==="PUT" && url.includes("/play")) { played=url; return new Response(null,{status:204}); }
    if (init.method==="PUT") return new Response(null,{status:204});
    return Response.json({device:{...orb,is_active:true},is_playing:true,item:{uri:"spotify:track:x",name:"Example"}});
  });
  expect((await execute({action:"track",query:"Example"})).data).toMatchObject({verified:true});
  expect(played).toContain("device_id=ORB");
});
it("Spotify 503 from a sleeping device: wakes it, retries, and plays",async()=>{
  await saveGrant(uid,"spotify",grant,"client");
  const calls:string[]=[];let failedOnce=false;let active=false;
  http.mockImplementation(async(url:string,init:RequestInit={})=>{
    const m=init.method??"GET";calls.push(m+" "+url.replace("https://api.spotify.com/v1/",""));
    if (url.endsWith("/devices")) return Response.json({devices:[{...device,is_active:active}]});
    if (url.endsWith("/me")) return Response.json({product:"premium"});
    if (url.includes("search?")) return Response.json({tracks:{items:[{uri:"spotify:track:x"}]}});
    if (m==="PUT" && url.endsWith("/me/player")) { active=true; return new Response(null,{status:204}); }
    if (m==="PUT" && url.includes("/play")) { if (!failedOnce) { failedOnce=true; return new Response(null,{status:503}); } return new Response(null,{status:204}); }
    return Response.json({device,is_playing:true,item:{uri:"spotify:track:x",name:"Example"}});
  });
  const {data}=await execute({action:"track",query:"Example"});
  expect(data).toMatchObject({verified:true});
  const i=calls.findIndex((c)=>c==="PUT me/player");
  expect(i).toBeGreaterThan(-1);
  expect(calls.findIndex((c)=>c.startsWith("PUT me/player/play"))).toBeGreaterThan(i);
});
it("with nothing playing, plays on the dashboard's own player (JARVIS) — no Spotify app needed",async()=>{
  await saveGrant(uid,"spotify",grant,"client");
  const jv={name:"JARVIS",id:"J",type:"Computer",is_active:false,volume_percent:80};
  const other={name:"Pixel",id:"P",type:"Smartphone",is_active:false,volume_percent:50};
  const puts:string[]=[];let active=false;
  http.mockImplementation(async(url:string,init:RequestInit={})=>{
    if (init.method==="PUT") { puts.push(url+" "+(init.body??"")); if (url.endsWith("/me/player")) active=true; return new Response(null,{status:204}); }
    if (url.endsWith("/devices")) return Response.json({devices:[{...jv,is_active:active},other]});
    if (url.endsWith("/me")) return Response.json({product:"premium"});
    if (url.includes("search?")) return Response.json({tracks:{items:[{uri:"spotify:track:x"}]}});
    return Response.json({device:{...jv,is_active:true},is_playing:true,item:{uri:"spotify:track:x",name:"Example"}});
  });
  const {data}=await execute({action:"track",query:"Example"});
  expect(data).toMatchObject({verified:true,device:"JARVIS"});
  expect(puts.some((p)=>p.includes("device_id=J"))).toBe(true);
});
