/** WhatsApp Web on the laptop: pure rules (tested). */

/** A phone number as WhatsApp wants it: digits with the country code. 10-digit Indian numbers get 91. null = not a number. */
export function waNumber(raw: string): string | null {
  let d = String(raw || "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (/^0\d{10}$/.test(d)) d = `91${d.slice(1)}`;
  else if (/^[6-9]\d{9}$/.test(d)) d = `91${d}`;
  d = d.replace(/\D/g, "");
  return /^\d{10,15}$/.test(d) ? d : null;
}

/** Messages a day from your own WhatsApp (slow and few keeps the number safe). WHATSAPP_DAILY_CAP changes it. */
export function dailyCap(env: Record<string, string | undefined> = process.env): number {
  // no daily limit unless you set one (WHATSAPP_DAILY_CAP); sends are still spaced out like a person
  const n = Number(env.WHATSAPP_DAILY_CAP);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : Infinity;
}

export function dayKey(d = new Date(), tz = "Asia/Kolkata"): string {
  try { return d.toLocaleDateString("en-CA", { timeZone: tz }); } catch { return d.toISOString().slice(0, 10); }
}

/** A document sent along with the message (the laptop downloads it from JARVIS and attaches it). */
export interface WaFile { kind: "quotation"; id: string; name: string }
export interface WaJob { id: string; to: string; text: string; name?: string; at: string; file?: WaFile; chat?: string; /** a reply to someone who messaged you: no daily limit */ reply?: boolean }
export interface WaSent { id: string; to: string; chat?: string; name?: string; ok: boolean; error?: string; at: string; text: string; file?: WaFile }
/** history: the chat's last messages before this one (oldest first; me = sent by the owner), read on the laptop. */
export interface WaInbox { chat: string; text: string; at: string; history?: { me: boolean; text: string }[] }
export interface WaState {
  queue: WaJob[]; sent: WaSent[]; inbox: WaInbox[];
  device: { loggedIn: boolean; needsQr: boolean; seen: string | null };
  wantOpen: boolean; day: string; count: number;
  /** ids of queued replies (not counted toward the daily limit of new messages) */
  replyIds?: string[];
}
export const emptyState = (): WaState => ({ queue: [], sent: [], inbox: [], device: { loggedIn: false, needsQr: false, seen: null }, wantOpen: false, day: "", count: 0 });

export function readState(m: unknown): WaState {
  const s = (m && typeof m === "object" ? m : {}) as Partial<WaState>;
  const e = emptyState();
  return {
    queue: Array.isArray(s.queue) ? s.queue : e.queue, sent: Array.isArray(s.sent) ? s.sent : e.sent, inbox: Array.isArray(s.inbox) ? s.inbox : e.inbox,
    device: { ...e.device, ...(s.device ?? {}) }, wantOpen: !!s.wantOpen, day: s.day ?? "", count: Number(s.count) || 0,
    ...(Array.isArray(s.replyIds) ? { replyIds: s.replyIds } : {}),
  };
}

/** New unread chats from the laptop, without repeats; newest kept (100). Pure. */
export function mergeInbox(have: WaInbox[], add: WaInbox[]): WaInbox[] {
  // the same text from the same chat is a duplicate only within 2 minutes (the same message reported twice) —
  // "hello" again tomorrow is a new message and must get its own reply
  const out = [...have];
  for (const x of add) {
    const chat = String(x.chat || "").slice(0, 120).trim(), text = String(x.text || "").slice(0, 600).trim();
    const at = x.at || new Date().toISOString();
    if (!chat || !text) continue;
    if (out.some((y) => y.chat === chat && y.text === text && Math.abs(Date.parse(y.at) - Date.parse(at)) < 120_000)) continue;
    out.push({ chat, text, at });
  }
  return out.slice(-100);
}

/** The laptop counts as online if it checked in within the last minute. */
export const deviceOnline = (s: WaState, now = Date.now()) => !!s.device.seen && now - Date.parse(s.device.seen) < 100_000;
