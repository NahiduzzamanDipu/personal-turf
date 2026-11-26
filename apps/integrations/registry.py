import json
import os

from apps.core.utils import decrypt, encrypt

from .models import Integration

# Definitions shown in Admin → API & Integrations. Secrets are write-only and stored encrypted.
INTEGRATIONS = [
    {
        "key": "sms.bulksmsbd", "name": "BulkSMSBD", "provider": "BulkSMSBD", "category": "SMS", "readiness": "AWAITING_CREDENTIALS",
        "config": [
            ("sendUrl", "Send SMS endpoint URL", "Copy the exact URL from the API page in your BulkSMSBD account."),
            ("balanceUrl", "Balance endpoint URL (optional)", "Also from your account's API page."),
            ("senderId", "Sender ID", "Your approved sender ID / masking name."),
            ("successCodes", "Success response codes", "Comma separated codes that mean 'accepted', from your API docs."),
            ("type", "Message type parameter", "e.g. text, or unicode for Bengali — per your API docs."),
        ],
        "secrets": [("apiKey", "API key", "BULKSMSBD_API_KEY")],
        "docs": "BulkSMSBD's API reference is only inside the customer panel, so endpoint URLs, parameter values and response codes are entered here rather than assumed. Until configured, messages are logged as SKIPPED — never shown as sent.",
    },
    {
        "key": "maps.google", "name": "Google Maps", "provider": "Google", "category": "MAPS", "readiness": "READY",
        "config": [("placeId", "Google Place ID (optional)", "")],
        "secrets": [("embedApiKey", "Maps Embed API key (restrict to your domain)", "GOOGLE_MAPS_EMBED_KEY")],
        "docs": "Directions use the documented Maps URLs API (https://www.google.com/maps/dir/?api=1&destination=…), which needs no key. The interactive map uses the Maps Embed API when a key is set, otherwise the keyless embed.",
    },
    {
        "key": "cctv.hikvision", "name": "Hikvision NVR (ISAPI)", "provider": "Hikvision", "category": "CCTV", "readiness": "AWAITING_CREDENTIALS",
        "config": [], "secrets": [],
        "docs": "Devices are managed under CCTV & Footage. ISAPI over HTTP Digest auth with per-device capability detection and an admin-assisted fallback when export isn't supported.",
    },
    {
        "key": "payment.manual", "name": "Manual payments (Cash / bKash / Nagad / Rocket / Bank)", "provider": "Internal", "category": "PAYMENT", "readiness": "READY",
        "config": [], "secrets": [],
        "docs": "Customers submit their transaction ID at checkout; staff verify it under Payments.",
    },
    {
        "key": "payment.bkash", "name": "bKash Tokenized Checkout", "provider": "bKash", "category": "PAYMENT", "readiness": "AWAITING_CREDENTIALS",
        "config": [("baseUrl", "API base URL", "Provided by bKash with your merchant credentials")],
        "secrets": [("appKey", "App key", None), ("appSecret", "App secret", None), ("username", "Username", None), ("password", "Password", None)],
        "docs": "PaymentProvider interface is in place (apps/integrations/payments.py). Automated checkout stays off until merchant credentials and bKash's official integration guide are available.",
    },
    {
        "key": "email.smtp", "name": "Email (SMTP)", "provider": "SMTP", "category": "EMAIL", "readiness": "AWAITING_CREDENTIALS",
        "config": [("host", "SMTP host", ""), ("port", "Port", "587 (STARTTLS) or 465 (TLS)"), ("from", "From address", ""), ("user", "Username", "")],
        "secrets": [("pass", "Password", "SMTP_PASSWORD")],
        "docs": "Standard SMTP using Django's mail backend.",
    },
    {"key": "messaging.whatsapp", "name": "WhatsApp Business", "provider": "Meta", "category": "MESSAGING", "readiness": "FUTURE", "config": [], "secrets": [], "docs": "Future-ready channel slot. Not connected."},
    {"key": "webhooks", "name": "Outgoing webhooks", "provider": "Internal", "category": "WEBHOOK", "readiness": "READY", "config": [], "secrets": [], "docs": "HMAC-signed POSTs for booking events with retries. Manage endpoints in the Webhooks tab."},
]
DEFS = {d["key"]: d for d in INTEGRATIONS}
ALWAYS_ON = {"payment.manual", "maps.google", "webhooks"}


def ensure_rows():
    for d in INTEGRATIONS:
        Integration.objects.get_or_create(key=d["key"], defaults={"name": d["name"], "provider": d["provider"], "category": d["category"], "is_enabled": d["key"] in ALWAYS_ON, "status": "OK" if d["key"] in ALWAYS_ON else "UNCONFIGURED"})


def _secrets(row: Integration) -> dict:
    try:
        return json.loads(decrypt(row.secrets_enc)) if row.secrets_enc else {}
    except json.JSONDecodeError:
        return {}


def load(key: str) -> dict | None:
    """Server-only: config + decrypted secrets (env fallbacks applied)."""
    row = Integration.objects.filter(key=key).first()
    if not row:
        return None
    secrets = _secrets(row)
    for skey, _label, env in DEFS.get(key, {}).get("secrets", []):
        if not secrets.get(skey) and env and os.environ.get(env):
            secrets[skey] = os.environ[env]
    return {"key": key, "enabled": row.is_enabled, "config": row.config or {}, "secrets": secrets, "timeout_ms": row.timeout_ms}


def save(key: str, *, enabled=None, environment=None, timeout_ms=None, config=None, secrets=None) -> Integration:
    row = Integration.objects.get(key=key)
    d = DEFS[key]
    allowed_cfg = {c[0] for c in d["config"]}
    allowed_sec = {s[0] for s in d["secrets"]}
    stored = _secrets(row)
    for k, v in (secrets or {}).items():
        if k in allowed_sec and v:
            stored[k] = v
    if config is not None:
        row.config = {k: str(v)[:500] for k, v in config.items() if k in allowed_cfg}
    if stored:
        row.secrets_enc = encrypt(json.dumps(stored))
    if enabled is not None:
        row.is_enabled = enabled
    if environment in ("production", "sandbox"):
        row.environment = environment
    if timeout_ms:
        row.timeout_ms = max(1000, min(int(timeout_ms), 120000))
    complete = all(stored.get(s[0]) or (s[2] and os.environ.get(s[2])) for s in d["secrets"])
    if not complete:
        row.status = "UNCONFIGURED"
    elif row.status == "UNCONFIGURED":
        row.status = "DEGRADED"
    row.save()
    return row


def public_view() -> list[dict]:
    out = []
    for row in Integration.objects.all():
        d = DEFS.get(row.key, {})
        loaded = load(row.key) or {"secrets": {}}
        out.append({"row": row, "def": d, "secrets_set": {s[0]: bool(loaded["secrets"].get(s[0])) for s in d.get("secrets", [])}})
    return out
