"use client";
import { isWakeCommand } from "./wake";

/** The JARVIS Android app exposes this bridge (UDP broadcast on your Wi-Fi). */
declare global { interface Window { JarvisNative?: { wakeLan?: (mac: string, broadcast: string) => boolean | string } } }

export { isWakeCommand };

/**
 * "Jarvis, wake up — daddy's home": ask the server for the laptop's MAC and let
 * this phone send the Wake-on-LAN packet. Returns what to tell the user.
 */
export async function wakeLaptop(): Promise<{ sent: boolean; message: string }> {
  try {
    const r = await fetch("/api/wake", { method: "POST" });
    const j = await r.json();
    if (!j?.ok) return { sent: false, message: "I couldn't reach JARVIS to wake the laptop." };
    const { mac, broadcast, configured } = j.data as { mac: string | null; broadcast: string; configured: boolean };
    if (!configured || !mac) return { sent: false, message: "I don't know your laptop's MAC address yet — add LAPTOP_MAC on the laptop with npm run set-key." };
    const native = typeof window !== "undefined" ? window.JarvisNative : undefined;
    if (native?.wakeLan) {
      const res = native.wakeLan(mac, broadcast);
      if (res === true || res === "ok") return { sent: true, message: "Waking up your laptop now." };
      return { sent: false, message: `The phone couldn't send the wake-up signal${typeof res === "string" ? `: ${res}` : ""}. Make sure you're on your home Wi-Fi.` };
    }
    return { sent: false, message: "To switch the laptop on, say it in the JARVIS phone app while you're on your home Wi-Fi (a browser can't send the wake-up signal)." };
  } catch {
    return { sent: false, message: "I couldn't reach JARVIS to wake the laptop." };
  }
}
