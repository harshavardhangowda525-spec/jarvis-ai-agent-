import "server-only";
import type { AgentEvent } from "@/lib/ai/agent";
import { sayToSecondPc } from "@/lib/second-pc/hub";
import { leadCommand, manualPost } from "./manual";

// Called only by the signed-in chat / paired orb routes, before adding context.
// A manual command executes once, without a model round trip or model arguments.
export async function* manualTurn(req: Request, userId: string, raw: string, signal: AbortSignal,
  otherwise: AsyncGenerator<AgentEvent>): AsyncGenerator<AgentEvent> {
  // "… on my second laptop" (typed chat, phone app): straight to that PC
  const there = await sayToSecondPc(raw);
  if (there) { yield { type: "text", delta: there }; yield { type: "done", text: there }; return; }
  const cmd = leadCommand(raw);
  if (!cmd) return yield* otherwise;
  let text = "Do you want a new lead search? Please say the quantity, business type and location, for example “Find 20 gyms in Bengaluru”.";
  try {
    // A paired Maps worker holds the same device credential as the laptop orb.
    // It may fetch approved work but cannot authorize its own discovery.
    if (req.headers.get("authorization")?.match(/^Bearer\s+jmf_/i)) {
      yield { type: "done", text: "Please start a lead search in signed-in JARVIS chat or CRM." };
      return;
    }
    signal.throwIfAborted();
    if (cmd.kind === "maps") {
      const { finderStatus, queueSearch, stopSearch } = await import("./service");
      const city = cmd.area || (await finderStatus(userId)).city;
      const scope = { category: cmd.category, area: city, city, limit: cmd.limit, noWebsite: cmd.noWebsite, trigger: "you" as const };
      signal.throwIfAborted();
      const { search, paired, finderOnline } = await queueSearch(userId, scope, await manualPost(req, userId, "maps", scope));
      const cancel = () => { void stopSearch(userId, search.id).catch(() => {}); };
      if (signal.aborted) { cancel(); return; }
      signal.addEventListener("abort", cancel, { once: true });
      text = `Queued up to ${search.limit} ${search.category} in ${city} on Google Maps. ${!paired ? "Pair the operator in CRM to start." : !finderOnline ? "Start the paired operator to run it." : "Track or stop it in CRM."}`;
    } else if (cmd.kind === "places") {
      const { leadsNow } = await import("./places");
      const r = await leadsNow(userId, await manualPost(req, userId, "places", 1), signal);
      text = r.error || `Google Places added ${r.added ?? 0} new leads.`;
    } else if (cmd.kind === "daily") {
      const { searchNow, advanceRun } = await import("@/lib/darwin/daily/run");
      const { run } = await searchNow(userId);
      const result = run.status === "running" ? await advanceRun(run.id, { grant: await manualPost(req, userId, "daily", run.id), signal }) : run;
      text = `Today's lead search: ${result.verified} verified. ${result.status === "running" ? "Paused. Ask to continue today's task." : result.status}`;
    }
  } catch (e) {
    if (signal.aborted) return;
    text = e instanceof Error && e.name === "CrmError" ? e.message : "The lead search could not run. Check the finder settings in CRM.";
  }
  yield { type: "text", delta: text };
  yield { type: "done", text };
}
