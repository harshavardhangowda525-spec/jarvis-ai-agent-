import { requireUser } from "@/lib/auth/session";
import { ok, fail, handleError } from "@/lib/api";
import { CloudBrowserError, getCloudTask, stopCloudTask } from "@/lib/cloud/hyperbrowser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ID = /^[A-Za-z0-9_-]{1,80}$/;

/** A cloud PC task's status, result and live-view link (the phone polls this while you watch). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    await requireUser();
    if (!ID.test(params.id)) return fail("Bad task id.", 400);
    return ok(await getCloudTask(params.id));
  } catch (e) {
    return e instanceof CloudBrowserError ? fail(e.message, e.status) : handleError(e);
  }
}

/** Stop a cloud PC task. */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    await requireUser();
    if (!ID.test(params.id)) return fail("Bad task id.", 400);
    await stopCloudTask(params.id);
    return ok({ stopped: true });
  } catch (e) {
    return e instanceof CloudBrowserError ? fail(e.message, e.status) : handleError(e);
  }
}
