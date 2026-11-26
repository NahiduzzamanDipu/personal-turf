import { loggedFetch } from "../http";
import { toMsisdn } from "@/lib/phone";
import type { SMSProviderInterface, SmsSendResult } from "./types";

export type BulkSmsBdConfig = {
  sendUrl: string;
  balanceUrl?: string;
  senderId: string;
  apiKey: string;
  successCodes: string[]; // codes from the account's API docs that mean "accepted"
  type?: string;
  timeoutMs?: number;
};

/**
 * BulkSMSBD adapter.
 *
 * The public site does not publish its API reference (it is inside the customer panel), so this
 * adapter does NOT hard-code endpoints or response codes. The operator pastes the send URL,
 * optional balance URL and the success codes from their account docs into
 * Admin → API & Integrations. The request uses the parameter names BulkSMSBD's panel documents
 * for its HTTP API (api_key, senderid, number, message, type); if your docs differ, change PARAMS.
 */
export const PARAMS = { apiKey: "api_key", sender: "senderid", number: "number", message: "message", type: "type" };

export function parseResponse(text: string, successCodes: string[]): SmsSendResult {
  const raw = text.trim();
  let code: string | undefined;
  let messageId: string | undefined;
  let message: string | undefined;
  try {
    const j = JSON.parse(raw);
    code = j.response_code != null ? String(j.response_code) : j.code != null ? String(j.code) : j.status != null ? String(j.status) : undefined;
    messageId = j.message_id ?? j.messageId ?? undefined;
    message = j.success_message || j.error_message || j.message;
  } catch {
    const m = raw.match(/\b(\d{3,4})\b/);
    code = m?.[1];
    message = raw.slice(0, 200);
  }
  if (code && successCodes.includes(code)) return { ok: true, messageId: messageId ? String(messageId) : undefined, raw };
  if (!successCodes.length) return { ok: false, retryable: false, error: "Success codes not configured for BulkSMSBD; cannot confirm delivery", raw };
  // Treat auth/balance/validation codes as permanent; unknown or server errors as retryable.
  const retryable = !code || /^5/.test(code);
  return { ok: false, retryable, error: `BulkSMSBD rejected the message${code ? ` (code ${code})` : ""}${message ? `: ${message}` : ""}`, raw };
}

export class BulkSmsBdProvider implements SMSProviderInterface {
  readonly name = "BulkSMSBD";
  constructor(private cfg: BulkSmsBdConfig) {}

  async send({ to, message }: { to: string; message: string }): Promise<SmsSendResult> {
    const body = new URLSearchParams({
      [PARAMS.apiKey]: this.cfg.apiKey,
      [PARAMS.sender]: this.cfg.senderId,
      [PARAMS.number]: toMsisdn(to),
      [PARAMS.message]: message,
      ...(this.cfg.type ? { [PARAMS.type]: this.cfg.type } : {}),
    });
    const res = await loggedFetch("sms.bulksmsbd", "send", this.cfg.sendUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      timeoutMs: this.cfg.timeoutMs,
      logBody: { number: toMsisdn(to), senderid: this.cfg.senderId, length: message.length },
    });
    if (res.status === null) return { ok: false, retryable: true, error: res.error ?? "Network error" };
    if (res.status >= 500) return { ok: false, retryable: true, error: res.error ?? `HTTP ${res.status}` };
    return parseResponse(res.text, this.cfg.successCodes);
  }

  async balance() {
    if (!this.cfg.balanceUrl) return null;
    const url = new URL(this.cfg.balanceUrl);
    url.searchParams.set(PARAMS.apiKey, this.cfg.apiKey);
    const res = await loggedFetch("sms.bulksmsbd", "balance", url.toString(), { timeoutMs: this.cfg.timeoutMs });
    if (!res.ok) return { ok: false as const, error: res.error ?? "Request failed" };
    try {
      const j = JSON.parse(res.text);
      return { ok: true as const, balance: String(j.balance ?? j.Balance ?? res.text).slice(0, 60) };
    } catch {
      return { ok: true as const, balance: res.text.trim().slice(0, 60) };
    }
  }

  async healthCheck() {
    const b = await this.balance();
    if (b === null) return { ok: true, message: "Configured. Add the balance URL to enable live health checks, or send a test SMS." };
    return b.ok ? { ok: true, message: `Connected. Balance: ${b.balance}` } : { ok: false, message: b.error };
  }
}
