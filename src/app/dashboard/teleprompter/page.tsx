import { Suspense } from "react";
import { PlanHome } from "@/components/aston/plan-home";
import { ScriptPrompter } from "@/components/aston/script-prompter";

export const dynamic = "force-dynamic";
export const metadata = { title: "Teleprompter — ASTON" };

/** Today's marketing plan in ASTON's teleprompter (?date=YYYY-MM-DD for an earlier day). */
export default function TeleprompterPage({ searchParams }: { searchParams: { script?: string } }) {
  // ?script=<id>: a reel or calling script JARVIS wrote; otherwise today's marketing plan
  if (searchParams.script) return <ScriptPrompter id={searchParams.script} />;
  return <Suspense fallback={<div style={{ height: "calc(100dvh - 4rem)", background: "#05070c" }} />}><PlanHome /></Suspense>;
}
