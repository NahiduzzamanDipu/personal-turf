import { loadIntegration } from "../registry";
import { BulkSmsBdProvider } from "./bulksmsbd";
import type { SMSProviderInterface } from "./types";

/** Returns the active SMS provider, or null if none is enabled and fully configured. */
export async function getSmsProvider(): Promise<SMSProviderInterface | null> {
  const i = await loadIntegration("sms.bulksmsbd");
  if (!i?.isEnabled) return null;
  const { sendUrl, balanceUrl, senderId, successCodes, type } = i.config;
  const apiKey = i.secrets.apiKey;
  if (!sendUrl || !senderId || !apiKey) return null;
  return new BulkSmsBdProvider({
    sendUrl,
    balanceUrl: balanceUrl || undefined,
    senderId,
    apiKey,
    successCodes: (successCodes ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    type: type || undefined,
    timeoutMs: i.timeoutMs,
  });
}

export type { SMSProviderInterface };
