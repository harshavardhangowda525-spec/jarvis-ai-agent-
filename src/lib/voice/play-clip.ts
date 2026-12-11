/** One owner per audio element. Cancellation never triggers fallback speech. */
export function playClip(el: HTMLAudioElement, blob: Blob, cancel: { current: (() => void) | null },
  prepare: () => Promise<void>, track: (b: Blob, url: string) => void, started: () => void): Promise<boolean> {
  if (!blob.size || (blob.type && !/^(audio\/|application\/octet-stream)/i.test(blob.type))) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const url = URL.createObjectURL(blob);
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.removeEventListener("playing", playing);
      el.removeEventListener("ended", ended);
      el.removeEventListener("error", failed);
      if (cancel.current === stop) cancel.current = null;
      if (el.src === url) { el.pause(); el.removeAttribute("src"); el.load(); }
      URL.revokeObjectURL(url);
      resolve(ok);
    };
    const playing = () => { clearTimeout(timer); started(); };
    const ended = () => finish(true);
    const failed = () => finish(false);
    const stop = () => finish(true);
    const timer = setTimeout(failed, 10000);
    cancel.current = stop;
    el.addEventListener("playing", playing);
    el.addEventListener("ended", ended);
    el.addEventListener("error", failed);
    try {
      el.src = url;
      track(blob, url);
      void prepare().then(() => { if (!settled) return el.play(); }).catch(failed);
    } catch { failed(); }
  });
}
