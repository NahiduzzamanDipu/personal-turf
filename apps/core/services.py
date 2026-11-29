from datetime import timedelta

from django.db import transaction
from django.db.models import F

from .errors import AppError
from .models import AuditLog, RateLimitHit, Setting
from .timeutil import now
from .utils import redact

# ───────── Typed settings with defaults ─────────

DEFAULTS = {
    "business.name": "Arena 71 Turf & Gaming",
    "business.tagline": "Premium turf. Next-level gaming.",
    "business.address": "Plot 12, Road 7, Sector 4, Uttara, Dhaka 1230",
    "business.phone": "+8801700000000",
    "business.whatsapp": "+8801700000000",
    "business.email": "hello@example.com",
    "business.website": "",
    "business.lat": 23.8759,
    "business.lng": 90.3795,
    "business.hours": "Open daily · 6:00 AM – 2:00 AM",
    "business.social": {"facebook": "", "instagram": "", "youtube": "", "tiktok": ""},
    "business.currency": "BDT",
    "business.timezone": "Asia/Dhaka",
    "business.defaultLanguage": "en",
    "booking.holdMinutes": 10,
    "booking.requireAccount": False,
    "booking.autoConfirmCash": False,
    "booking.reminderHoursBefore": 2,
    "booking.allowedMethods": ["CASH", "BKASH", "NAGAD", "ROCKET", "BANK"],
    "booking.youtubeVideoUrl": "",
    "booking.refundPolicy": "Full refund of the advance if cancelled before the cancellation deadline. No refund after the deadline.",
    "payments.manualInstructions": {
        "BKASH": "Send Money to 01700-000000 (Personal) and enter the TrxID.",
        "NAGAD": "Send Money to 01700-000000 and enter the TrxID.",
        "ROCKET": "Send Money to 01700-0000000 and enter the TrxID.",
        "BANK": "Transfer to the account shown at the front desk and enter the reference.",
    },
    "cctv.bufferBeforeMinutes": 5,
    "cctv.bufferAfterMinutes": 5,
    "cctv.requireApproval": True,
    "cctv.linkTtlHours": 72,
    "cctv.retentionDays": 14,
    "cctv.maxRequestAgeDays": 7,
    "sms.enabled": True,
    "sms.senderLabel": "Arena71",
    "notifications.adminPhones": [],
}


def get_setting(key: str):
    try:
        return Setting.objects.get(pk=key).value
    except Setting.DoesNotExist:
        return DEFAULTS[key]


def get_settings(keys=None) -> dict:
    keys = list(keys or DEFAULTS.keys())
    stored = {s.key: s.value for s in Setting.objects.filter(key__in=keys)}
    return {k: stored.get(k, DEFAULTS.get(k)) for k in keys}


def set_setting(key: str, value) -> None:
    if key not in DEFAULTS:
        raise AppError("BAD_SETTING", f"Unknown setting {key}")
    Setting.objects.update_or_create(key=key, defaults={"value": value})


def business() -> dict:
    s = get_settings([k for k in DEFAULTS if k.startswith("business.")])
    return {k.split(".", 1)[1]: v for k, v in s.items()}


# ───────── Audit ─────────


def audit(actor, action: str, entity: str, entity_id="", details=None, ip: str = "") -> None:
    AuditLog.objects.create(
        actor_id=getattr(actor, "pk", actor) if actor else None,
        action=action,
        entity=entity,
        entity_id=str(entity_id or "")[:64],
        details=redact(details) if details is not None else None,
        ip=ip[:64],
    )


# ───────── Rate limiting (DB-backed, works across processes) ─────────


def rate_limit(key: str, limit: int, window_seconds: int) -> None:
    key = key[:191]
    t = now()
    with transaction.atomic():
        row = RateLimitHit.objects.select_for_update().filter(pk=key).first()
        if row is None or row.reset_at < t:
            RateLimitHit.objects.update_or_create(key=key, defaults={"count": 1, "reset_at": t + timedelta(seconds=window_seconds)})
            return
        if row.count >= limit:
            retry = int((row.reset_at - t).total_seconds()) + 1
            raise AppError("RATE_LIMITED", f"Too many requests. Try again in {retry}s.", 429, {"retryAfter": retry})
        RateLimitHit.objects.filter(pk=key).update(count=F("count") + 1)


def client_ip(request) -> str:
    fwd = request.META.get("HTTP_X_FORWARDED_FOR", "")
    return (fwd.split(",")[0].strip() if fwd else request.META.get("REMOTE_ADDR", "")) or "local"
