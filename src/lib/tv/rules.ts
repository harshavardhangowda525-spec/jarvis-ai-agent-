/** Pure rules for the TV (Android TV, e.g. OnePlus) — each command → the adb arguments the laptop runs. Tested. */
export const TV_APPS: Record<string, string> = {
  youtube: "com.google.android.youtube.tv",
  netflix: "com.netflix.ninja",
  prime: "com.amazon.amazonvideo.livingroom",
  "prime video": "com.amazon.amazonvideo.livingroom",
  hotstar: "in.startv.hotstar",
  jiohotstar: "in.startv.hotstar",
  spotify: "com.spotify.tv.android",
  "youtube music": "com.google.android.youtube.tvmusic",
  zee5: "com.graymatrix.did",
  sonyliv: "com.sonyliv",
  "play store": "com.android.vending",
  settings: "com.android.tv.settings",
};

export type TvAction = "on" | "off" | "power" | "volume_up" | "volume_down" | "mute" | "play_pause" | "home" | "back" | "open_app" | "play_youtube" | "open_url" | "type";

const key = (k: string) => ["shell", "input", "keyevent", k];

/** One request → one or more adb argument lists (run in order). null when it can't be done. */
export function tvCommands(action: TvAction, o: { app?: string; videoId?: string; url?: string; text?: string; steps?: number } = {}): string[][] | null {
  const n = Math.min(15, Math.max(1, Math.round(o.steps ?? 3)));
  switch (action) {
    case "on": return [key("KEYCODE_WAKEUP")];
    case "off": return [key("KEYCODE_SLEEP")];
    case "power": return [key("KEYCODE_POWER")];
    case "volume_up": return Array.from({ length: n }, () => key("KEYCODE_VOLUME_UP"));
    case "volume_down": return Array.from({ length: n }, () => key("KEYCODE_VOLUME_DOWN"));
    case "mute": return [key("KEYCODE_VOLUME_MUTE")];
    case "play_pause": return [key("KEYCODE_MEDIA_PLAY_PAUSE")];
    case "home": return [key("KEYCODE_HOME")];
    case "back": return [key("KEYCODE_BACK")];
    case "open_app": {
      const pkg = TV_APPS[String(o.app ?? "").toLowerCase().trim()] ?? (/^[a-z][\w]*(\.[\w]+)+$/i.test(o.app ?? "") ? o.app! : null);
      return pkg ? [key("KEYCODE_WAKEUP"), ["shell", "monkey", "-p", pkg, "-c", "android.intent.category.LEANBACK_LAUNCHER", "1"]] : null;
    }
    case "play_youtube":
      return o.videoId && /^[\w-]{6,20}$/.test(o.videoId)
        ? [key("KEYCODE_WAKEUP"), ["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", `https://www.youtube.com/watch?v=${o.videoId}`, TV_APPS.youtube]]
        : null;
    case "open_url":
      return o.url && /^https?:\/\/[^\s"'`$;|&<>]+$/.test(o.url) ? [key("KEYCODE_WAKEUP"), ["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", o.url]] : null;
    case "type": {
      // adb "input text": spaces as %s; only plain characters (no shell specials)
      const t = String(o.text ?? "").replace(/[^\w .,@-]/g, "").trim().slice(0, 200);
      return t ? [["shell", "input", "text", t.replace(/ /g, "%s")]] : null;
    }
  }
  return null;
}

/** A TV address the user gave ("192.168.1.7" / "192.168.1.7:5555") → "ip:port", or null. */
export function tvAddress(raw: string): string | null {
  const m = String(raw).trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{2,5}))?$/);
  if (!m || m.slice(1, 5).some((x) => Number(x) > 255)) return null;
  return `${m.slice(1, 5).join(".")}:${m[5] ?? "5555"}`;
}
