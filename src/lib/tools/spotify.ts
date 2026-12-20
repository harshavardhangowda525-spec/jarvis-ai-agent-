import "server-only";
import { z } from "zod";
import { spawn } from "node:child_process";
import { access } from "@/lib/integrations/grants";
import { getDb } from "@/lib/db";
import { ToolError, type ToolDefinition } from "./types";

const actions = ["current","devices","pause","resume","skip","volume","track","playlist","transfer","my_music","save_my_music"] as const;
const schema=z.object({action:z.enum(actions),query:z.string().trim().min(1).max(200).optional(),songs:z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  device:z.string().trim().min(1).max(100).optional(),volume:z.number().int().min(0).max(100).optional()});
type Input=z.infer<typeof schema>;
type Device={id:string|null;name:string;type:string;is_active:boolean;is_restricted:boolean;supports_volume?:boolean;volume_percent?:number};
type Playlist={name:string;uri:string};
type State={device?:Device;item?:{uri:string;name:string;artists?:{name:string}[]};context?:{uri:string};is_playing?:boolean};
const busy = new Set<string>();
const cooldown = new Map<string,number>();
const norm=(s:string)=>s.trim().toLowerCase();
const title=(s:State|null)=>({playing:s?.is_playing??false,song:s?.item?.name??null,artists:s?.item?.artists?.map(a=>a.name),device:s?.device?.name,volume:s?.device?.volume_percent});
function api(uid:string) {
  let current=access(uid,"spotify");
  return async (path:string,method="GET",body?:object) => {
    const wait=(cooldown.get(uid)??0)-Date.now();
    if (wait>0) throw new ToolError("Spotify rate limit. Wait "+Math.ceil(wait/1000)+" seconds.");
    cooldown.delete(uid);
    const send=(token:string)=>fetch("https://api.spotify.com/v1/"+path,{method,redirect:"error",cache:"no-store",
      signal:AbortSignal.timeout(9000),headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:body?JSON.stringify(body):undefined});
    const token=await current;
    let r=await send(token);
    if (r.status===401) {
      current=access(uid,"spotify",token);
      r=await send(await current);
    }
    // Spotify's player answers 502/503 now and then (a device waking up, a busy server): try twice more
    for (let n=0;n<2 && (r.status===502 || r.status===503 || r.status===500);n++) {
      await new Promise(resolve=>setTimeout(resolve,700*(n+1)));
      r=await send(await current);
    }
    if (r.status===429) {
      const seconds=Math.max(1,Number(r.headers.get("retry-after"))||30);
      cooldown.set(uid,Date.now()+seconds*1000);
      throw new ToolError("Spotify is rate limited. Wait "+seconds+" seconds.");
    }
    if (r.status===403) throw new ToolError("Spotify denied control. Check Premium, app access and device restrictions.");
    if (r.status===404) throw new ToolError("Open Spotify on the target device and start a track there first.");
    if (r.status>=500) throw new ToolError("Spotify's servers didn't answer ("+r.status+") — usually the player is asleep. Keep the JARVIS dashboard open with the voice on, then ask again.");
    if (!r.ok) throw new ToolError("Spotify request failed ("+r.status+"). Playback is unconfirmed.");
    // Spotify's player now answers some commands with 200 and an empty body: that's success, not a crash
    const text=r.status===204 ? "" : await r.text();
    if (!text.trim()) return null;
    try { return JSON.parse(text); } catch { return null; }
  };
}
/**
 * No Spotify player anywhere: open the Spotify app on the laptop by itself (no screen control) and wait for it to
 * come online — about 5–10 s. Works when JARVIS runs on the Windows laptop; elsewhere there is nothing to open.
 */
export async function wakeLaptopSpotify(list:()=>Promise<Device[]>, launch:()=>boolean = launchSpotifyApp, waitMs=15000, stepMs=1000):Promise<Device[]> {
  if (!launch()) return [];
  const end=Date.now()+waitMs;
  while (Date.now()<end) {
    await new Promise(resolve=>setTimeout(resolve,stepMs));
    const found=(await list().catch(()=>[] as Device[])).filter(d=>d.id && !d.is_restricted);
    if (found.length) return found;
  }
  return [];
}
function launchSpotifyApp():boolean {
  if (process.platform!=="win32") return false;
  try {
    spawn("cmd",["/c","start","","spotify:"],{detached:true,stdio:"ignore",windowsHide:true}).unref();
    return true;
  } catch { return false; }
}
/** How long a play request waits for JARVIS's own player to come online (tests set 0). */
export const playerWait={ms:12000};
function choose(devices:Device[],requested?:string) {
  const usable=devices.filter(d=>d.id && !d.is_restricted);
  const key=norm(requested||"");
  // JARVIS's own players first, always: the dashboard ("JARVIS"), else the orb's speaker ("JARVIS Orb").
  // The Spotify app / phone only when you name them.
  const ours=()=>{ const dash=usable.filter(d=>norm(d.name)==="jarvis"); return dash.length?dash.slice(0,1):usable.filter(d=>norm(d.name)==="jarvis orb").slice(0,1); };
  if (!key && ours().length) return ours()[0];
  let matches=key?usable.filter(d=>norm(d.name)===key):usable.filter(d=>d.is_active);
  if (!matches.length && /^(my )?(laptop|pc|computer|desktop)$/.test(key)) matches=usable.filter(d=>norm(d.type)==="computer");
  if (!key && !matches.length && usable.length===1) matches=usable;

  // "on my laptop" with several laptop players (Spotify app + JARVIS's own): the Spotify app if it's there, else ours
  if (matches.length>1 && /^(my )?(laptop|pc|computer|desktop)$/.test(key)) { const app=matches.filter(d=>!/^jarvis( orb)?$/.test(norm(d.name))); matches=app.length===1?app:ours(); }
  if (/^(jarvis|dashboard|here|this|orb|the orb|laptop orb)$/.test(key) && !matches.length) matches=ours();
  if (matches.length!==1) throw new ToolError(usable.length?"Choose a Spotify device by name: "+usable.map(d=>d.name).join(", "):"No Spotify player is on. Open the JARVIS dashboard and start the voice (it's a Spotify speaker called JARVIS), or open Spotify on a device.");
  return matches[0];
}
async function playlist(call:ReturnType<typeof api>,query?:string) {
  const key=norm(query||"").replace(/^my /,"").replace(/ playlist$/,"");
  const favorite=!key || /^favou?rites?$/.test(key);
  const configured=process.env.SPOTIFY_FAVORITE_PLAYLIST_ID?.trim();
  if (favorite && configured && /^[a-zA-Z0-9]{22}$/.test(configured)) return "spotify:playlist:"+configured;
  const list:Playlist[]=[];
  for (let offset=0;offset<500;offset+=50) {
    const page=await call("me/playlists?limit=50&offset="+offset);
    list.push(...page.items.filter((v:Playlist|null)=>v?.name && v?.uri));
    if (!page.next) break;
  }
  const matches=list.filter(v=>favorite?/^(my )?favou?rites?( playlist)?$/.test(norm(v.name)):norm(v.name)===norm(query||"") || norm(v.name)===key);
  if (matches.length!==1) throw new ToolError("Which saved playlist? Give its exact name. "+list.slice(0,5).map(x=>x.name).join(", "));
  return matches[0].uri;
}
/** The user's "play music" list (in order), kept in their integrations. */
async function myMusic(uid:string):Promise<string[]> {
  const row=await getDb().integration.findUnique({where:{userId_provider:{userId:uid,provider:"music_list"}},select:{metadata:true}}).catch(()=>null);
  return ((row?.metadata as {songs?:string[]}|null)?.songs??[]).filter(Boolean);
}
async function control(uid:string,i:Input) {
  const act=i.action;
  if (act==="save_my_music") {
    if (!i.songs?.length) throw new ToolError("Which songs, in order?");
    const metadata={songs:i.songs};
    await getDb().integration.upsert({where:{userId_provider:{userId:uid,provider:"music_list"}},create:{userId:uid,provider:"music_list",status:"connected",metadata},update:{metadata}});
    return {saved:i.songs};
  }
  if (act==="volume" && i.volume===undefined) throw new ToolError("Specify a volume from 0 to 100.");
  if (act==="track" && (!i.query || /^(this|that)( song| track)?$/i.test(i.query))) throw new ToolError("Which song or artist?");
  const call=api(uid);
  const read=():Promise<State|null>=>call("me/player");
  if (act==="current") return title(await read());
  const devices=async():Promise<Device[]> => (await call("me/player/devices")).devices;
  if (act==="devices") return (await devices()).map(d=>({name:d.name,type:d.type,active:d.is_active,restricted:d.is_restricted}));
  const [profile,available,before]=await Promise.all([call("me"),devices(),act==="skip"?read():null]);
  // Newer development apps omit product. The playback endpoint then enforces eligibility.
  if (profile.product && profile.product!=="premium") throw new ToolError("Spotify Premium is required for playback.");
  let found=available;
  // JARVIS's own player not online yet (the orb's speaker starting, the dashboard loading): wait for it —
  // never open the Spotify app for this; it plays in JARVIS. The app only when you ask for it by name.
  const isOurs=(d:Device)=>/^jarvis( orb)?$/.test(norm(d.name));
  const wantsApp=/\b(spotify app|app|phone|mobile|tv|speaker)\b/.test(norm(i.device||""));
  if (!wantsApp && !found.some(d=>d.id && !d.is_restricted && isOurs(d)) && act!=="pause" && act!=="skip" && act!=="volume") {
    const end=Date.now()+playerWait.ms;
    while (Date.now()<end && !found.some(d=>d.id && !d.is_restricted && isOurs(d))) { await new Promise(r=>setTimeout(r,1000)); found=await devices().catch(()=>found); }
    if (!found.some(d=>d.id && !d.is_restricted && isOurs(d)) && !i.device) throw new ToolError("JARVIS's music player isn't on yet. Keep the laptop orb running (it's the \"JARVIS Orb\" speaker) or open the JARVIS dashboard with the voice on, then ask again. Don't open the Spotify app or use screen control for music.");
  }
  if (wantsApp && !found.some(d=>d.id && !d.is_restricted)) {
    found=await wakeLaptopSpotify(devices);
    if (!found.length) throw new ToolError("I opened the Spotify app but it didn't come online in 15 seconds — is it signed in? Then ask again.");
  }
  const d=choose(found,i.device);
  if (act==="volume" && d.supports_volume===false) throw new ToolError("This device does not support volume control.");
  if (!d.is_active && (act==="pause" || act==="skip" || act==="volume")) throw new ToolError("Start playback on "+d.name+" first.");
  const device="device_id="+encodeURIComponent(d.id!);
  let uri:string|undefined;
  if (act==="track") {
    const found=await call("search?type=track&limit=1&q="+encodeURIComponent(i.query!));
    uri=found.tracks?.items?.[0]?.uri;
    if (!uri) throw new ToolError("No matching track found.");
  }
  if (act==="playlist") uri=await playlist(call,i.query);
  // "play music": the user's own list, in their order (all queued in one go)
  let list:string[]=[];
  if (act==="my_music") {
    const saved=await myMusic(uid);
    if (!saved.length) throw new ToolError("You haven't given me your music list yet — tell me the songs in order.");
    for (const q of saved) { const f=await call("search?type=track&limit=1&q="+encodeURIComponent(q)); const u=f.tracks?.items?.[0]?.uri; if (u) list.push(u); }
    if (!list.length) throw new ToolError("I couldn't find those songs on Spotify.");
    uri=list[0];
  }
  // a device that isn't the active one yet: wake it first (Spotify often answers 503 when told to play on it directly)
  if (!d.is_active && (act==="track" || act==="playlist")) {
    await call("me/player","PUT",{device_ids:[d.id],play:false});
    await new Promise(resolve=>setTimeout(resolve,600));
  }
  if (act==="transfer" || (act==="resume" && !d.is_active)) {
    await call("me/player","PUT",{device_ids:[d.id],play:true});
  } else if (act==="skip") await call("me/player/next?"+device,"POST");
  else if (act==="volume") await call("me/player/volume?volume_percent="+i.volume+"&"+device,"PUT");
  else if (act==="pause") await call("me/player/pause?"+device,"PUT");
  else await call("me/player/play?"+device,"PUT",act==="my_music"?{uris:list}:act==="track"?{uris:[uri]}:act==="playlist"?{context_uri:uri}:undefined);
  // a playlist or "my music" keeps looping until you say stop / pause
  if (act==="playlist" || act==="my_music") await call("me/player/repeat?state=context&"+device,"PUT").catch(()=>{});
  for (const ms of [150,450,900]) {
    await new Promise(resolve=>setTimeout(resolve,ms));
    const s=await read();
    if (!s?.device || s.device.id!==d.id) continue;
    const verified=act==="pause"?s.is_playing===false:act==="volume"?s.device.volume_percent===i.volume:
      s.is_playing===true && (act==="skip"?!!before?.item?.uri && !!s.item?.uri && s.item.uri!==before.item.uri:
        act==="track"||act==="my_music"?s.item?.uri===uri:act==="playlist"?s.context?.uri===uri:true);
    if (verified) return {verified:true,...title(s)};
  }
  throw new ToolError("Spotify accepted the command but the new playback state is unconfirmed. Check current playback before repeating it.");
}
export const spotifyTool:ToolDefinition<Input>={
  name:"spotify",agentScope:"jarvis",activityLabel:"Checking Spotify",schema,
  description:"Use for music playback. 'Play music' / 'play my music' (no song named) → my_music: plays the user's own saved list in their order, on repeat until they say stop or pause (playlists repeat too). save_my_music with songs[] saves/replaces that list (in order). current identifies the song, devices lists outputs. track needs a known query (ask if ambiguous), playlist takes an exact saved name or omit for favourite. transfer with device laptop starts music there. Volume is an absolute percent. Never report success unless verified. Do not repeat a failed command. Music always plays in JARVIS's own player (the dashboard 'JARVIS' or the orb's 'JARVIS Orb' speaker) — leave device empty. Only set device when the user names one (\"on my phone\", \"on the Spotify app\"). NEVER open the Spotify app, and NEVER use computer_task, open_app or open_link for music.",
  inputSchema:{type:"object",properties:{action:{type:"string",enum:[...actions]},query:{type:"string"},songs:{type:"array",items:{type:"string"}},device:{type:"string"},volume:{type:"integer",minimum:0,maximum:100}},required:["action"]},
  async execute(input,ctx) {
    const write=!["current","devices"].includes(input.action);
    if (write && busy.has(ctx.userId)) throw new ToolError("A Spotify command is already running.");
    if (write) busy.add(ctx.userId);
    try { return {data:await control(ctx.userId,input)}; }
    catch (e) { if (e instanceof ToolError) throw e; throw new ToolError("Spotify unavailable. Check playback before repeating a command."); }
    finally { if (write) busy.delete(ctx.userId); }
  },
};
