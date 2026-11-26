import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { redact, redactText, redactUrl } from "@/lib/redact";

export type LoggedResponse = { ok: boolean; status: number | null; text: string; headers: Headers | null; error?: string; durationMs: number; requestId: string };

/**
 * fetch() wrapper used by every provider adapter:
 * timeout, ApiLog entry (credentials redacted), integration health counters.
 */
export async function loggedFetch(
  integrationKey: string,
  action: string,
  url: string,
  init: RequestInit & { timeoutMs?: number; retryCount?: number; logBody?: unknown } = {},
): Promise<LoggedResponse> {
  const requestId = randomUUID();
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 10_000);
  let status: number | null = null;
  let text = "";
  let headers: Headers | null = null;
  let error: string | undefined;
  try {
    const res = await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
    status = res.status;
    headers = res.headers;
    text = await res.text();
    if (!res.ok) error = `HTTP ${res.status}`;
  } catch (e: any) {
    error = e?.name === "AbortError" ? `Timeout after ${init.timeoutMs ?? 10_000}ms` : String(e?.message ?? e);
  } finally {
    clearTimeout(timer);
  }
  const durationMs = Date.now() - started;
  const ok = !error;
  await recordApiCall(integrationKey, {
    action,
    method: init.method ?? "GET",
    endpoint: redactUrl(url),
    statusCode: status,
    durationMs,
    success: ok,
    error,
    requestId,
    retryCount: init.retryCount ?? 0,
    requestBody: init.logBody !== undefined ? JSON.stringify(redact(init.logBody)) : null,
    responseBody: text ? redactText(text).slice(0, 2000) : null,
  });
  return { ok, status, text, headers, error, durationMs, requestId };
}

export async function recordApiCall(
  integrationKey: string,
  log: { action: string; method: string; endpoint: string; statusCode: number | null; durationMs: number; success: boolean; error?: string; requestId: string; retryCount: number; requestBody?: string | null; responseBody?: string | null },
) {
  try {
    await db.apiLog.create({ data: { provider: integrationKey, ...log, error: log.error ?? null } });
    await db.integration.updateMany({
      where: { key: integrationKey },
      data: log.success
        ? { requestCount: { increment: 1 }, lastSuccessAt: new Date(), status: "OK" }
        : { requestCount: { increment: 1 }, errorCount: { increment: 1 }, lastErrorAt: new Date(), lastError: log.error?.slice(0, 300), status: "DEGRADED" },
    });
  } catch (e) {
    console.error("[api-log] failed to record", e);
  }
}
