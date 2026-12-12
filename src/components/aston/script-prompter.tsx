"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Teleprompter } from "./teleprompter";
import type { PromptSection } from "@/lib/plans/schema";

/** A saved script (reel or calling) on the teleprompter. */
export function ScriptPrompter({ id }: { id: string }) {
  const router = useRouter();
  const [d, setD] = useState<{ title: string; sections: PromptSection[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch(`/api/scripts?id=${encodeURIComponent(id)}`, { cache: "no-store" }).then((r) => r.json()).then((j) => (j?.ok ? setD(j.data) : setErr(j?.error?.message ?? j?.error ?? "Couldn't open the script."))).catch(() => setErr("Couldn't reach JARVIS."));
  }, [id]);
  if (err) return <div className="p-8 text-white/80">{err}</div>;
  if (!d) return <div style={{ height: "calc(100dvh - 4rem)", background: "#05070c" }} />;
  const call = /^calling script/i.test(d.title);
  return <Teleprompter sections={d.sections} heading={d.title.replace(/^(Calling|Reel) script:\s*/i, "")} sub={call ? "Calling script — read it, then listen" : "Reel script — look at the lens"}
    toolbar={<button onClick={() => router.push("/dashboard/teleprompter")} className="rounded-lg border border-white/15 px-3 py-1.5 text-[12px] text-white/70 hover:text-white">Today&apos;s plan</button>} />;
}
