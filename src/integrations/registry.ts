import { db } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/crypto";

export type IntegrationDef = {
  key: string;
  name: string;
  provider: string;
  category: "SMS" | "MAPS" | "CCTV" | "PAYMENT" | "EMAIL" | "MESSAGING" | "WEBHOOK";
  /** Non-secret fields shown in the admin form. */
  configFields: { key: string; label: string; placeholder?: string; help?: string }[];
  /** Secret fields: write-only from the admin UI, stored encrypted, never returned to the browser. */
  secretFields: { key: string; label: string; envFallback?: string }[];
  docs: string;
  status: "READY" | "AWAITING_CREDENTIALS" | "FUTURE";
};

export const INTEGRATIONS: IntegrationDef[] = [
  {
    key: "sms.bulksmsbd",
    name: "BulkSMSBD",
    provider: "BulkSMSBD",
    category: "SMS",
    configFields: [
      { key: "sendUrl", label: "Send SMS endpoint URL", placeholder: "Copy from your BulkSMSBD panel → API docs", help: "Exact URL from the API page in your BulkSMSBD account." },
      { key: "balanceUrl", label: "Balance endpoint URL (optional)", placeholder: "Copy from your BulkSMSBD panel → API docs" },
      { key: "senderId", label: "Sender ID", placeholder: "Approved sender ID / masking name" },
      { key: "successCodes", label: "Success response codes", placeholder: "Comma separated, from your API docs", help: "Response codes that mean the message was accepted." },
      { key: "type", label: "Message type parameter", placeholder: "text or unicode (Bengali)" },
    ],
    secretFields: [{ key: "apiKey", label: "API key", envFallback: "BULKSMSBD_API_KEY" }],
    docs: "Endpoint URLs, parameter names and response codes come from the API documentation inside your BulkSMSBD account (not publicly reachable). Paste them here; nothing is assumed.",
    status: "AWAITING_CREDENTIALS",
  },
  {
    key: "maps.google",
    name: "Google Maps",
    provider: "Google",
    category: "MAPS",
    configFields: [{ key: "placeId", label: "Google Place ID (optional)", placeholder: "ChIJ…" }],
    secretFields: [{ key: "embedApiKey", label: "Maps Embed API key (browser-restricted)", envFallback: "NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY" }],
    docs: "Uses the Maps Embed API for the interactive map and the public Maps URLs API (https://www.google.com/maps/dir/?api=1&destination=…) for directions, which needs no key. Restrict the embed key to your domain.",
    status: "READY",
  },
  {
    key: "cctv.hikvision",
    name: "Hikvision NVR (ISAPI)",
    provider: "Hikvision",
    category: "CCTV",
    configFields: [],
    secretFields: [],
    docs: "Devices are managed under CCTV & Footage. The adapter speaks ISAPI over HTTP Digest auth, detects capabilities per device, and falls back to an admin-assisted workflow when export is unsupported.",
    status: "AWAITING_CREDENTIALS",
  },
  {
    key: "payment.manual",
    name: "Manual payments (Cash / bKash / Nagad / Rocket / Bank)",
    provider: "Internal",
    category: "PAYMENT",
    configFields: [],
    secretFields: [],
    docs: "Customers submit their transaction ID at checkout; staff verify and confirm it from Payments. Always available.",
    status: "READY",
  },
  {
    key: "payment.bkash",
    name: "bKash Tokenized Checkout",
    provider: "bKash",
    category: "PAYMENT",
    configFields: [{ key: "baseUrl", label: "API base URL", placeholder: "Provided by bKash with your merchant credentials" }],
    secretFields: [
      { key: "appKey", label: "App key" },
      { key: "appSecret", label: "App secret" },
      { key: "username", label: "Username" },
      { key: "password", label: "Password" },
    ],
    docs: "Adapter interface is in place (src/integrations/payments). Automated checkout is not enabled until merchant credentials and the official integration guide from bKash are provided.",
    status: "AWAITING_CREDENTIALS",
  },
  {
    key: "email.smtp",
    name: "Email (SMTP)",
    provider: "SMTP",
    category: "EMAIL",
    configFields: [
      { key: "host", label: "SMTP host" },
      { key: "port", label: "Port", placeholder: "587" },
      { key: "from", label: "From address" },
      { key: "user", label: "Username" },
    ],
    secretFields: [{ key: "pass", label: "Password", envFallback: "SMTP_PASSWORD" }],
    docs: "Standard SMTP with STARTTLS (port 587) or TLS (465).",
    status: "AWAITING_CREDENTIALS",
  },
  {
    key: "messaging.whatsapp",
    name: "WhatsApp Business",
    provider: "Meta",
    category: "MESSAGING",
    configFields: [],
    secretFields: [],
    docs: "Future-ready: the notification system has a channel slot for WhatsApp. Not connected.",
    status: "FUTURE",
  },
  {
    key: "webhooks",
    name: "Outgoing webhooks",
    provider: "Internal",
    category: "WEBHOOK",
    configFields: [],
    secretFields: [],
    docs: "Signed (HMAC-SHA256, header X-Signature) POSTs for booking events. Manage endpoints under API & Integrations → Webhooks.",
    status: "READY",
  },
];

export function getDef(key: string) {
  return INTEGRATIONS.find((i) => i.key === key);
}

export async function ensureIntegrationRows() {
  for (const d of INTEGRATIONS) {
    await db.integration.upsert({
      where: { key: d.key },
      create: { key: d.key, name: d.name, provider: d.provider, category: d.category, isEnabled: d.key === "payment.manual" || d.key === "maps.google" || d.key === "webhooks" },
      update: { name: d.name, provider: d.provider, category: d.category },
    });
  }
}

export type LoadedIntegration = {
  key: string;
  isEnabled: boolean;
  config: Record<string, string>;
  secrets: Record<string, string>;
  timeoutMs: number;
};

/** Server-only: loads config + decrypted secrets (env fallbacks applied). */
export async function loadIntegration(key: string): Promise<LoadedIntegration | null> {
  const row = await db.integration.findUnique({ where: { key } });
  if (!row) return null;
  const def = getDef(key);
  let secrets: Record<string, string> = {};
  if (row.secretsEnc) {
    try {
      secrets = JSON.parse(decrypt(row.secretsEnc));
    } catch {
      secrets = {};
    }
  }
  for (const f of def?.secretFields ?? []) if (!secrets[f.key] && f.envFallback && process.env[f.envFallback]) secrets[f.key] = process.env[f.envFallback]!;
  let config: Record<string, string> = {};
  try {
    config = JSON.parse(row.config);
  } catch {
    /* empty */
  }
  return { key, isEnabled: row.isEnabled, config, secrets, timeoutMs: row.timeoutMs };
}

/** Merges provided secrets (blank = keep existing) and stores them encrypted. */
export async function saveIntegration(key: string, input: { isEnabled?: boolean; config?: Record<string, string>; secrets?: Record<string, string>; timeoutMs?: number; environment?: string }) {
  const row = await db.integration.findUniqueOrThrow({ where: { key } });
  let secrets: Record<string, string> = {};
  if (row.secretsEnc) {
    try {
      secrets = JSON.parse(decrypt(row.secretsEnc));
    } catch {
      /* reset */
    }
  }
  for (const [k, v] of Object.entries(input.secrets ?? {})) if (v) secrets[k] = v;
  const def = getDef(key);
  const configured = (def?.secretFields ?? []).every((f) => secrets[f.key] || (f.envFallback && process.env[f.envFallback]));
  return db.integration.update({
    where: { key },
    data: {
      isEnabled: input.isEnabled ?? row.isEnabled,
      config: input.config ? JSON.stringify(input.config) : row.config,
      secretsEnc: Object.keys(secrets).length ? encrypt(JSON.stringify(secrets)) : row.secretsEnc,
      timeoutMs: input.timeoutMs ?? row.timeoutMs,
      environment: input.environment ?? row.environment,
      status: configured ? (row.status === "UNCONFIGURED" ? "DEGRADED" : row.status) : "UNCONFIGURED",
    },
  });
}

/** Safe view for the browser: which secrets are set, never their values. */
export async function publicIntegrationView() {
  const rows = await db.integration.findMany({ orderBy: { category: "asc" } });
  return Promise.all(
    rows.map(async (r) => {
      const def = getDef(r.key);
      const loaded = await loadIntegration(r.key);
      return {
        key: r.key,
        name: r.name,
        provider: r.provider,
        category: r.category,
        isEnabled: r.isEnabled,
        environment: r.environment,
        status: r.status,
        timeoutMs: r.timeoutMs,
        lastSuccessAt: r.lastSuccessAt,
        lastErrorAt: r.lastErrorAt,
        lastError: r.lastError,
        requestCount: r.requestCount,
        errorCount: r.errorCount,
        config: loaded?.config ?? {},
        secretsSet: Object.fromEntries((def?.secretFields ?? []).map((f) => [f.key, !!loaded?.secrets[f.key]])),
        def: def ? { configFields: def.configFields, secretFields: def.secretFields.map(({ key, label }) => ({ key, label })), docs: def.docs, status: def.status } : null,
      };
    }),
  );
}
