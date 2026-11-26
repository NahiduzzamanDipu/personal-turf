const SENSITIVE = /(pass(word)?|secret|token|api[_-]?key|authorization|pin|otp|card|cvv)/i;

/** Deep-redacts sensitive keys. Long strings are truncated so logs stay small. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[depth]";
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE.test(k) ? "[REDACTED]" : redact(v, depth + 1);
    return out;
  }
  if (typeof value === "string" && value.length > 2000) return `${value.slice(0, 2000)}…`;
  return value;
}

/** Strips credentials from URLs: sensitive query params and userinfo. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    u.username = "";
    u.password = "";
    for (const k of [...u.searchParams.keys()]) if (SENSITIVE.test(k)) u.searchParams.set(k, "REDACTED");
    return u.toString();
  } catch {
    return url.replace(/(api_key|token|password)=[^&]+/gi, "$1=REDACTED");
  }
}

export function redactText(s: string): string {
  return s
    .replace(/("?(?:password|api_key|apikey|token|secret)"?\s*[:=]\s*)"?[^",&\s<]+"?/gi, "$1[REDACTED]")
    .slice(0, 4000);
}
