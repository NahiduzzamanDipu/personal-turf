from datetime import timedelta

from apps.core.timeutil import now

from .services import deliver, notify


def booking_reminder(payload):
    from apps.bookings.models import Booking
    from apps.bookings.status import ACTIVE_STATUSES

    b = Booking.objects.select_related("customer").filter(pk=payload["bookingId"]).first()
    # Skip if cancelled or rescheduled since the reminder was queued.
    if not b or b.status not in ACTIVE_STATUSES or b.starts_at.isoformat() != payload["startsAt"]:
        return
    notify("gaming.reminder" if b.type == "GAMING" else "booking.reminder", booking=b)
    if b.amount_paid < b.deposit_required:
        notify("payment.reminder", booking=b)


def footage_process(payload):
    from apps.cctv.services import process_footage_request

    process_footage_request(payload["requestId"])


def webhook_deliver(payload):
    from apps.integrations.webhooks import deliver as wd

    wd(payload["webhookId"], payload["event"], payload["data"])


HANDLERS = {
    "notification.send": deliver,
    "booking.reminder": booking_reminder,
    "footage.process": footage_process,
    "webhook.deliver": webhook_deliver,
}


def housekeeping(state: dict) -> dict:
    """Runs every minute from the worker."""
    from apps.bookings.engine import change_status, purge_expired_holds
    from apps.bookings.models import Booking
    from apps.cctv.services import purge_expired_footage

    out = {"holds": purge_expired_holds(), "footage": 0, "completed": 0}
    if now() - state.get("footage_at", now() - timedelta(hours=2)) > timedelta(hours=1):
        out["footage"] = purge_expired_footage()
        state["footage_at"] = now()
    for b in Booking.objects.filter(status__in=["CHECKED_IN", "IN_PROGRESS"], ends_at__lt=now() - timedelta(hours=1)):
        try:
            change_status(b.pk, "COMPLETED", None, "Auto-completed")
            out["completed"] += 1
        except Exception:  # noqa: BLE001
            pass
    return out
