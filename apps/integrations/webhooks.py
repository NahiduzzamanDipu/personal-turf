import json

from apps.core.timeutil import now
from apps.core.utils import sign

from .http import logged_request
from .models import Webhook

EVENTS = ["booking.created", "booking.status_changed", "payment.recorded", "footage.ready"]


def emit(event: str, data: dict) -> None:
    from apps.notifications.queue import enqueue

    try:
        for h in Webhook.objects.filter(is_active=True):
            events = [e.strip() for e in h.events.split(",")]
            if event in events or "*" in events:
                enqueue("webhook.deliver", {"webhookId": h.pk, "event": event, "data": data}, max_attempts=5)
    except Exception:  # noqa: BLE001
        pass


def deliver(webhook_id, event, data):
    h = Webhook.objects.filter(pk=webhook_id, is_active=True).first()
    if not h:
        return
    body = json.dumps({"event": event, "data": data, "sentAt": now().isoformat()})
    r = logged_request("webhooks", event, "POST", h.url, data=body.encode(), timeout_ms=8000, log_body={"event": event},
                       headers={"Content-Type": "application/json", "X-Signature": sign(body, h.secret), "X-Event": event})
    Webhook.objects.filter(pk=h.pk).update(last_status=r.status or 0, last_delivered_at=now())
    if not r.ok:
        raise RuntimeError(r.error or "Webhook delivery failed")
