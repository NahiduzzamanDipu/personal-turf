import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { z, ZodError } from "zod";
import { AppError } from "./errors";

export type ApiOk<T> = { ok: true; data: T };
export type ApiErr = { ok: false; error: { code: string; message: string; details?: unknown } };

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data } satisfies ApiOk<T>, { status });
}

export function fail(code: string, message: string, status = 400, details?: unknown) {
  return NextResponse.json({ ok: false, error: { code, message, details } } satisfies ApiErr, { status });
}

/** Wraps a route handler with uniform error handling and same-origin CSRF protection for mutations. */
export function handler<C = unknown>(fn: (req: Request, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") await assertSameOrigin(req);
      return await fn(req, ctx);
    } catch (e) {
      return toErrorResponse(e);
    }
  };
}

export function toErrorResponse(e: unknown) {
  if (e instanceof AppError) {
    const res = fail(e.code, e.message, e.status, e.details);
    if (e.status === 429 && e.details && typeof e.details === "object" && "retryAfter" in e.details) {
      res.headers.set("Retry-After", String((e.details as { retryAfter: number }).retryAfter));
    }
    return res;
  }
  if (e instanceof ZodError) {
    return fail("VALIDATION_ERROR", e.issues[0]?.message ?? "Invalid input", 422, z.flattenError(e).fieldErrors);
  }
  console.error("[api] unhandled", e);
  return fail("INTERNAL_ERROR", "Something went wrong. Please try again.", 500);
}

/**
 * CSRF: session cookies are SameSite=Lax, and we additionally require that browser
 * mutations come from our own origin. Requests authenticated by API key (no cookie) skip this.
 */
async function assertSameOrigin(req: Request) {
  if (req.headers.get("authorization")?.startsWith("Bearer ")) return;
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  try {
    if (new URL(origin).host !== host) throw new AppError("CSRF", "Cross-site request blocked", 403);
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError("CSRF", "Cross-site request blocked", 403);
  }
}

export async function parseBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new AppError("BAD_JSON", "Request body must be valid JSON", 400);
  }
  return schema.parse(json);
}

export function searchParams(req: Request) {
  return new URL(req.url).searchParams;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
}
