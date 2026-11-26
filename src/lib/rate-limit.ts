import { db } from "./db";
import { AppError } from "./errors";

/**
 * Fixed-window rate limiter stored in the DB so it works across server instances.
 * Throws 429 when exceeded.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number) {
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowSeconds * 1000);
  const row = await db.rateLimitHit.findUnique({ where: { key } });
  if (!row || row.resetAt < now) {
    await db.rateLimitHit.upsert({ where: { key }, create: { key, count: 1, resetAt }, update: { count: 1, resetAt } });
    return;
  }
  if (row.count >= limit) {
    const retry = Math.ceil((row.resetAt.getTime() - now.getTime()) / 1000);
    throw new AppError("RATE_LIMITED", `Too many requests. Try again in ${retry}s.`, 429, { retryAfter: retry });
  }
  await db.rateLimitHit.update({ where: { key }, data: { count: { increment: 1 } } });
}
