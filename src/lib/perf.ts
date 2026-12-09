"use client";

/**
 * Keeps the dashboard smooth on ordinary laptops.
 *
 * - skipFrame(): decorative canvas loops draw at 30 fps (15 fps in lite mode)
 *   instead of every screen refresh. The orb and anything you interact with
 *   are not throttled.
 * - Lite mode (html[data-perf="lite"]): turns off the costliest effects
 *   (backdrop blur, glow filters, endless decorative CSS animations). It
 *   switches on by itself when the first seconds run below ~45 fps, or set
 *   localStorage "jarvis.perf" to "lite" / "full" to force it.
 */
const KEY = "jarvis.perf";
const last = new WeakMap<object, number>();

export const isLite = () => typeof document !== "undefined" && document.documentElement.dataset.perf === "lite";

/** true = skip drawing this frame. `key` is the loop's own draw function. */
export function skipFrame(key: object, now = performance.now()): boolean {
  const gap = isLite() ? 66 : 33;
  const prev = last.get(key) ?? 0;
  if (now - prev < gap - 2) return true;
  last.set(key, now);
  return false;
}

/** Decide lite / full once per page load. Pure part: the fps threshold. */
export const needsLite = (fps: number, cores?: number) => fps < 45 || (!!cores && cores <= 2);

let started = false;
export function initPerfMode() {
  if (started || typeof window === "undefined") return;
  started = true;
  const html = document.documentElement;
  let forced: string | null = null;
  try { forced = localStorage.getItem(KEY); } catch { /* storage blocked */ }
  if (forced === "lite" || forced === "full") { html.dataset.perf = forced; return; }
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { html.dataset.perf = "lite"; return; }
  // measure ~2 s of real frames once the page has settled
  setTimeout(() => {
    let n = 0; const t0 = performance.now();
    const f = (t: number) => {
      if (document.hidden) { html.dataset.perf ??= "full"; return; }
      n++;
      if (t - t0 < 2000) { requestAnimationFrame(f); return; }
      const fps = n / ((t - t0) / 1000);
      html.dataset.perf = needsLite(fps, navigator.hardwareConcurrency) ? "lite" : "full";
    };
    requestAnimationFrame(f);
  }, 2500);
}

/** For a settings switch: "lite" | "full" | null (= automatic). */
export function setPerfMode(mode: "lite" | "full" | null) {
  try { if (mode) localStorage.setItem(KEY, mode); else localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  if (mode) document.documentElement.dataset.perf = mode;
}

/**
 * An element's size, kept up to date by a ResizeObserver. Reading clientWidth
 * inside an animation loop makes the browser re-lay-out the page every frame;
 * this reads the cached numbers instead.
 */
export function watchSize(el: HTMLElement): { w: number; h: number; stop: () => void } {
  const box = { w: el.clientWidth, h: el.clientHeight, stop: () => {} };
  if (typeof ResizeObserver === "undefined") return box;
  const ro = new ResizeObserver(([e]) => { const r = e.contentRect; box.w = Math.round(r.width); box.h = Math.round(r.height); });
  ro.observe(el);
  box.stop = () => ro.disconnect();
  return box;
}
