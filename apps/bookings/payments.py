from django.db import transaction
from django.db.models import Sum

from apps.core.errors import bad_request, not_found
from apps.core.services import audit
from apps.core.timeutil import now
from apps.core.utils import human_code

from .engine import change_status, payment_status_for
from .models import Booking, Payment, Refund


def _recalc(booking_id) -> Booking:
    b = Booking.objects.get(pk=booking_id)
    paid = Payment.objects.filter(booking=b, status="COMPLETED").aggregate(s=Sum("amount"))["s"] or 0
    refunded = Refund.objects.filter(booking=b, status="COMPLETED").aggregate(s=Sum("amount"))["s"] or 0
    b.amount_paid, b.amount_refunded = paid, refunded
    b.payment_status = payment_status_for(b.total, paid, refunded)
    b.save(update_fields=["amount_paid", "amount_refunded", "payment_status", "updated_at"])
    return b


def _maybe_confirm(b: Booking, actor, note):
    if b.status in ("PENDING", "AWAITING_PAYMENT") and b.amount_paid >= max(1, b.deposit_required):
        change_status(b.pk, "CONFIRMED", actor, note)


def record_payment(booking_id, amount: int, method: str, actor, transaction_id: str = "", note: str = "") -> Payment:
    from apps.integrations.webhooks import emit
    from apps.notifications.services import notify

    if not isinstance(amount, int) or amount <= 0:
        raise bad_request("Amount must be a positive whole number")
    with transaction.atomic():
        b = Booking.objects.select_for_update().filter(pk=booking_id).first()
        if not b:
            raise not_found("Booking")
        if amount > b.due:
            raise bad_request(f"Amount exceeds the due balance (৳{b.due})")
        p = Payment.objects.create(booking=b, customer=b.customer, amount=amount, method=method, status="COMPLETED", transaction_id=(transaction_id or "")[:64],
                                   note=(note or "")[:300], receipt_no=human_code("RC", 8), recorded_by=actor, verified_at=now())
        b = _recalc(b.pk)
        audit(actor, "payment.record", "Booking", b.pk, {"amount": amount, "method": method, "receipt": p.receipt_no})
    notify("payment.received" if b.payment_status == "PAID" else "payment.partial", booking=b, dedupe=f":{p.pk}")
    _maybe_confirm(b, actor, "Auto-confirmed after payment")
    emit("payment.recorded", {"bookingId": b.pk, "amount": p.amount, "method": p.method, "receiptNo": p.receipt_no})
    return p


def verify_payment(payment_id, actor, approve: bool, note: str = "") -> Booking:
    from apps.notifications.services import notify

    p = Payment.objects.filter(pk=payment_id).first()
    if not p or not p.booking_id:
        raise not_found("Payment")
    if p.status != "PENDING_VERIFICATION":
        raise bad_request("Payment is not awaiting verification")
    p.status = "COMPLETED" if approve else "FAILED"
    p.verified_at, p.recorded_by = now(), actor
    if note:
        p.note = note[:300]
    p.save()
    b = _recalc(p.booking_id)
    audit(actor, "payment.verify" if approve else "payment.reject", "Payment", p.pk)
    if approve:
        notify("payment.received" if b.payment_status == "PAID" else "payment.partial", booking=b, dedupe=f":{p.pk}")
        _maybe_confirm(b, actor, "Confirmed after payment verification")
    return Booking.objects.get(pk=b.pk)


def create_refund(booking_id, amount: int, method: str, actor, reason: str = "", complete: bool = False, transaction_id: str = "") -> Refund:
    b = Booking.objects.filter(pk=booking_id).first()
    if not b:
        raise not_found("Booking")
    refundable = b.net_paid
    if amount <= 0 or amount > refundable:
        raise bad_request(f"Refund must be between ৳1 and ৳{refundable}")
    r = Refund.objects.create(booking=b, amount=amount, method=method, reason=(reason or "")[:300], status="COMPLETED" if complete else "PENDING",
                              transaction_id=(transaction_id or "")[:64], processed_by=actor if complete else None, processed_at=now() if complete else None)
    audit(actor, "refund.create", "Booking", b.pk, {"amount": amount, "complete": complete})
    if complete:
        _after_refund(b.pk, actor)
    elif b.status != "REFUND_PENDING" and b.status in ("CANCELLED", "REJECTED", "NO_SHOW", "COMPLETED"):
        change_status(b.pk, "REFUND_PENDING", actor)
    return r


def complete_refund(refund_id, actor, transaction_id: str = "") -> None:
    r = Refund.objects.filter(pk=refund_id).first()
    if not r:
        raise not_found("Refund")
    if r.status != "PENDING":
        raise bad_request("Refund already processed")
    r.status, r.processed_at, r.processed_by = "COMPLETED", now(), actor
    if transaction_id:
        r.transaction_id = transaction_id[:64]
    r.save()
    audit(actor, "refund.complete", "Refund", r.pk)
    _after_refund(r.booking_id, actor)


def _after_refund(booking_id, actor):
    from apps.notifications.services import notify

    b = _recalc(booking_id)
    if b.payment_status == "REFUNDED":
        if b.status in ("CANCELLED", "REJECTED", "NO_SHOW", "COMPLETED"):
            change_status(b.pk, "REFUND_PENDING", actor)
        if Booking.objects.get(pk=b.pk).status == "REFUND_PENDING":
            change_status(b.pk, "REFUNDED", actor)
    else:
        notify("refund.completed", booking=b, dedupe=f":{now().timestamp()}")
