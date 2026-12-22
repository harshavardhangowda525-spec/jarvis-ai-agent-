import "server-only";
import { getDb } from "@/lib/db";
import { chatIsClient } from "./core";

/**
 * Clients JARVIS wrote to for Pulse (last 14 days), or who asked us to stop (forever), are handled by the Pulse
 * rules only: the reply desk and the email autopilot must not answer them as well (they may quote prices).
 */
export interface PulseHeld { channel: string; to: string; contact: string | null; clientName: string }
export async function pulseHeld(userId: string): Promise<PulseHeld[]> {
  return getDb().pulseLog.findMany({
    where: { userId, OR: [{ optOut: true }, { status: { in: ["sending", "queued", "sent", "uncertain"] }, sentAt: { gte: new Date(Date.now() - 14 * 86_400_000) } }] },
    select: { channel: true, to: true, contact: true, clientName: true },
  });
}
export const holdsChat = (held: PulseHeld[], chat: string) => held.some((h) => h.channel === "WhatsApp" && chatIsClient(chat, { whatsapp: h.to, contact: h.contact, name: h.clientName }));
export const holdsEmail = (held: PulseHeld[], email: string) => held.some((h) => h.channel === "Email" && h.to.toLowerCase() === email.trim().toLowerCase());
