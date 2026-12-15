import logging
import re

from django.conf import settings
from django.db import IntegrityError

from apps.core.services import business, get_setting
from apps.core.timeutil import fmt_date, fmt_duration, fmt_time, now
from apps.core.utils import fmt_bdt

from .models import InAppNotification, NotificationLog, NotificationTemplate
from .queue import PermanentJobError, enqueue

log = logging.getLogger(__name__)

EVENTS = {
    "booking.received": "Booking request received",
    "booking.confirmed": "Booking confirmed",
    "booking.rejected": "Booking rejected",
    "booking.cancelled": "Booking cancelled",
    "booking.rescheduled": "Booking rescheduled",
    "booking.reminder": "Upcoming booking reminder",
    "payment.received": "Payment received",
    "payment.partial": "Partial payment received",
    "payment.reminder": "Payment reminder",
    "refund.completed": "Refund processed",
    "gaming.confirmed": "Gaming booking confirmed",
    "gaming.reminder": "Gaming session reminder",
    "event.registered": "Event registration received",
    "footage.received": "Footage request received",
    "footage.ready": "Footage ready",
    "footage.rejected": "Footage request rejected",
    "promo.offer": "Promotional offer (consent required)",
    "admin.new_booking": "Admin alert: new booking",
    "admin.alert": "Admin alert: general",
}

VARIABLES = ["customer_name", "booking_id", "turf_name", "gaming_setup", "game_name", "date", "start_time", "end_time", "duration", "price",
             "paid_amount", "due_amount", "venue_address", "booking_status", "contact_number", "business_name", "link", "extra"]


def render(body: str, ctx: dict) -> str:
    if not body:
        return ""
    return re.sub(r"\{\{\s*([a-z_]+)\s*\}\}", lambda m: "" if ctx.get(m.group(1)) is None else str(ctx[m.group(1)]), body)


def _vars(booking=None, footage=None, registration=None, extra=None):
    b = business()
    v = {"business_name": b["name"], "venue_address": b["address"], "contact_number": b["phone"], "extra": extra}
    rec = {"phone": None, "email": None, "customer": None}
    if footage is not None:
        booking = footage.booking
        v["link"] = f"{settings.APP_URL}/account/bookings/{footage.booking_id}/"
    if booking is not None:
        v.update({
            "customer_name": booking.customer.name, "booking_id": booking.code,
            "turf_name": booking.resource_name if booking.type == "TURF" else None,
            "gaming_setup": booking.resource_name if booking.type == "GAMING" else None,
            "game_name": booking.game_name or None, "date": fmt_date(booking.starts_at), "start_time": fmt_time(booking.starts_at),
            "end_time": fmt_time(booking.ends_at), "duration": fmt_duration(booking.duration_minutes), "price": fmt_bdt(booking.total),
            "paid_amount": fmt_bdt(booking.net_paid), "due_amount": fmt_bdt(booking.due), "booking_status": booking.status_label,
        })
        v.setdefault("link", f"{settings.APP_URL}/booking/lookup/?code={booking.code}")
        if not v.get("link"):
            v["link"] = f"{settings.APP_URL}/booking/lookup/?code={booking.code}"
        rec = {"phone": booking.customer.phone, "email": booking.customer.email, "customer": booking.customer}
    if registration is not None:
        v.update({"customer_name": registration.customer.name, "date": fmt_date(registration.event.starts_at), "start_time": fmt_time(registration.event.starts_at), "extra": registration.event.title})
        rec = {"phone": registration.customer.phone, "email": registration.customer.email, "customer": registration.customer}
    return v, rec


def notify(event: str, *, booking=None, footage=None, registration=None, extra=None, dedupe: str = "") -> None:
    """Fan an event out to every enabled template channel. Each message gets a unique idempotency key,
    so retries or double-clicks never send duplicates. Never raises into business logic."""
    try:
        templates = list(NotificationTemplate.objects.filter(event=event, is_enabled=True))
        if not templates:
            return
        v, rec = _vars(booking, footage, registration, extra)
        ref = str(getattr(booking, "pk", None) or getattr(footage, "pk", None) or getattr(registration, "pk", None) or "none")
        is_admin = event.startswith("admin.")
        for t in templates:
            body = render(t.body, v)
            if t.channel == "SMS":
                if not get_setting("sms.enabled"):
                    continue
                if event == "promo.offer" and not (rec["customer"] and rec["customer"].sms_consent):
                    continue
                targets = [str(p).strip() for p in (get_setting("notifications.adminPhones") or []) if str(p).strip()] if is_admin else ([rec["phone"]] if rec["phone"] else [])
                for phone in targets:
                    queue_message(event, "SMS", phone, body, f"{event}:{ref}:SMS:{phone}{dedupe}", ref)
            elif t.channel == "EMAIL" and (rec["email"] or "").strip() and not is_admin:
                email = rec["email"].strip()
                subject = render(t.subject, v) if t.subject else EVENTS.get(event, event)
                queue_message(event, "EMAIL", email, f"{subject}\n\n{body}", f"{event}:{ref}:EMAIL{dedupe}", ref)
            elif t.channel == "IN_APP":
                from apps.accounts.models import User

                if is_admin:
                    users = User.objects.filter(is_active=True, role__key__in=["super_admin", "admin", "manager"])
                else:
                    cust = rec["customer"]
                    users = User.objects.filter(pk=cust.user_id) if cust and cust.user_id else User.objects.none()
                title = render(t.subject, v) if t.subject else EVENTS.get(event, event)
                InAppNotification.objects.bulk_create([InAppNotification(user=u, title=title[:200], body=body[:500], link=(v.get("link") or "")[:300]) for u in users])
    except Exception:  # noqa: BLE001
        log.exception("notify(%s) failed", event)


def queue_message(event, channel, recipient, body, key, ref="") -> NotificationLog | None:
    key = key[:191]
    if NotificationLog.objects.filter(idempotency_key=key).exists():
        return None
    try:
        entry = NotificationLog.objects.create(event=event, channel=channel, recipient=recipient, body=body, idempotency_key=key, ref_id=ref)
    except IntegrityError:
        return None  # raced with an identical send
    enqueue("notification.send", {"logId": entry.pk}, unique_key=f"notif:{entry.pk}", max_attempts=4)
    return entry


def deliver(payload: dict) -> None:
    """Job handler: send one NotificationLog through its channel's provider."""
    from apps.integrations.email import get_email_provider
    from apps.integrations.sms import get_sms_provider

    entry = NotificationLog.objects.filter(pk=payload["logId"]).first()
    if not entry or entry.status == "SENT":
        return
    entry.attempts += 1
    entry.save(update_fields=["attempts"])
    if entry.channel == "SMS":
        provider = get_sms_provider()
        if not provider:
            entry.status, entry.error = "SKIPPED", "SMS provider not configured or disabled"
            entry.save(update_fields=["status", "error"])
            return
        r = provider.send(entry.recipient, entry.body)
        if not r.ok:
            entry.status, entry.error, entry.provider = "FAILED", r.error[:500], provider.name
            entry.save(update_fields=["status", "error", "provider"])
            if r.retryable:
                raise RuntimeError(r.error)
            raise PermanentJobError(r.error)
        entry.status, entry.provider, entry.provider_ref, entry.sent_at, entry.error = "SENT", provider.name, (r.message_id or "")[:80], now(), ""
        entry.save()
    elif entry.channel == "EMAIL":
        provider = get_email_provider()
        if not provider:
            entry.status, entry.error = "SKIPPED", "Email provider not configured"
            entry.save(update_fields=["status", "error"])
            return
        subject, _, text = entry.body.partition("\n\n")
        try:
            provider.send(entry.recipient, subject, text or subject)
        except Exception as e:
            entry.status, entry.error = "FAILED", str(e)[:500]
            entry.save(update_fields=["status", "error"])
            raise
        entry.status, entry.provider, entry.sent_at = "SENT", provider.name, now()
        entry.save()
