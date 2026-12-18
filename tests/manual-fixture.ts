import { vi } from "vitest";
const session = vi.hoisted(() => ({ user: "" }));
export { session };
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: session.user }) }));
import { manualPost } from "@/lib/prospects/manual";
import type { queueSearch } from "@/lib/prospects/service";
import type { findNewLeads } from "@/lib/darwin/discovery";

export async function grantFor(userId: string, operation: "daily" | "instagram" | "discovery" | "maps", scope: unknown) {
  const path = { daily: "darwin/daily", instagram: "darwin/instagram", discovery: "darwin/search", maps: "prospects/finder" }[operation];
  const req = new Request("https://test.invalid/api/" + path, { method: "POST", body: JSON.stringify(scope) });
  await req.json();
  session.user = userId;
  return manualPost(req, userId, operation, scope);
}

export async function queue(userId: string, scope: Parameters<typeof queueSearch>[1]) {
  const service = await import("@/lib/prospects/service");
  return service.queueSearch(userId, scope, await grantFor(userId, "maps", scope));
}

export async function discover(scope: Parameters<typeof findNewLeads>[0]) {
  const service = await import("@/lib/darwin/discovery");
  return service.findNewLeads(scope, await grantFor(scope.userId, "discovery", scope));
}
