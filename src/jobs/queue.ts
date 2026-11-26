import { db } from "@/lib/db";

export type JobHandler = (payload: any) => Promise<void>;

export async function enqueueJob(type: string, payload: unknown, opts: { runAt?: Date; uniqueKey?: string; maxAttempts?: number } = {}) {
  if (opts.uniqueKey) {
    const existing = await db.job.findUnique({ where: { uniqueKey: opts.uniqueKey } });
    if (existing) return existing;
  }
  try {
    return await db.job.create({
      data: { type, payload: JSON.stringify(payload), runAt: opts.runAt ?? new Date(), uniqueKey: opts.uniqueKey, maxAttempts: opts.maxAttempts ?? 5 },
    });
  } catch (e: any) {
    if (e?.code === "P2002" && opts.uniqueKey) return db.job.findUnique({ where: { uniqueKey: opts.uniqueKey } });
    throw e;
  }
}

/** Exponential backoff: 30s, 2m, 8m, 32m… capped at 2h. */
export function backoffMs(attempt: number) {
  return Math.min(30_000 * 4 ** Math.max(0, attempt - 1), 2 * 3600_000);
}

/**
 * Claims and runs due jobs. Claiming uses a conditional update (status PENDING -> RUNNING)
 * so two workers never run the same job.
 */
export async function runDueJobs(handlers: Record<string, JobHandler>, limit = 20, now = new Date()) {
  // Recover jobs stuck in RUNNING (worker crashed) after 10 minutes.
  await db.job.updateMany({ where: { status: "RUNNING", lockedAt: { lt: new Date(now.getTime() - 600_000) } }, data: { status: "PENDING" } });
  const due = await db.job.findMany({ where: { status: "PENDING", runAt: { lte: now } }, orderBy: { runAt: "asc" }, take: limit });
  const results: { id: string; type: string; ok: boolean; error?: string }[] = [];
  for (const job of due) {
    const claimed = await db.job.updateMany({ where: { id: job.id, status: "PENDING" }, data: { status: "RUNNING", lockedAt: new Date(), attempts: { increment: 1 } } });
    if (!claimed.count) continue;
    const h = handlers[job.type];
    try {
      if (!h) throw new Error(`No handler for job type ${job.type}`);
      await h(JSON.parse(job.payload));
      await db.job.update({ where: { id: job.id }, data: { status: "DONE", lastError: null } });
      results.push({ id: job.id, type: job.type, ok: true });
    } catch (e: any) {
      const attempts = job.attempts + 1;
      const final = attempts >= job.maxAttempts || e?.permanent;
      await db.job.update({
        where: { id: job.id },
        data: { status: final ? "FAILED" : "PENDING", lastError: String(e?.message ?? e).slice(0, 1000), runAt: new Date(Date.now() + backoffMs(attempts)) },
      });
      results.push({ id: job.id, type: job.type, ok: false, error: String(e?.message ?? e) });
    }
  }
  return results;
}

export class PermanentJobError extends Error {
  permanent = true;
}
