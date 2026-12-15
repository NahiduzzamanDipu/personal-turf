"""Booking engine: availability, quotes, checkout holds, booking lifecycle.

Double-booking protection (works on MySQL/InnoDB and SQLite):
 1. Every booking/hold transaction first takes a row lock on the resource (SELECT … FOR UPDATE),
    so concurrent bookings for the same turf/setup are serialised.
 2. An overlap check inside that transaction catches clashes even if the slot grid changed.
 3. A unique constraint on (resource_key, starts_at) is the last line of defence.
"""
import secrets
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from django.db import IntegrityError, transaction
from django.db.models import F, Q

from apps.catalog.models import Coupon, Facility, Game, GamingSetup, MaintenanceWindow, PriceRule, SessionCategory, SpecialDate
from apps.core.errors import AppError, bad_request, conflict, not_found
from apps.core.services import audit, get_setting
from apps.core.timeutil import local_date_of, now, today
from apps.core.utils import human_code, percent_of

from .customers import log_activity, upsert_customer
from .models import Booking, BookingItem, BookingStatusHistory, SlotOccupancy
from .slots import ResourceConfig, classify_session, evaluate_coupon, generate_grid, overlaps, price_slot, slot_label, validate_selection
from .status import ACTIVE_STATUSES, CHANGEABLE, PENDING_STATUSES, RELEASING_STATUSES, can_transition

TAKEN = "Sorry, one or more of these slots was just taken. Please pick another time."


# ───────── Resources ─────────


def load_resource(type_: str, rid, lock: bool = False) -> ResourceConfig:
    rid = str(rid)
    if not rid.isdigit():
        raise not_found("Resource")
    if type_ == "TURF":
        qs = Facility.objects.filter(pk=rid, is_bookable=True)
        f = (qs.select_for_update() if lock else qs).first()
        if not f:
            raise not_found("Turf")
        return ResourceConfig("TURF", str(f.pk), f.name, f.hourly_price, f.open_minute, f.close_minute, f.slot_minutes, f.buffer_minutes, f.min_slots, f.max_slots, f.advance_days, f.cancel_hours_before, f.deposit_percent, f.is_active, False)
    if type_ == "GAMING":
        qs = GamingSetup.objects.filter(pk=rid)
        s = (qs.select_for_update() if lock else qs).first()
        if not s:
            raise not_found("Gaming setup")
        return ResourceConfig("GAMING", str(s.pk), s.name, s.hourly_price, s.open_minute, s.close_minute, s.slot_minutes, 0, s.min_slots, s.max_slots, s.advance_days, s.cancel_hours_before, s.deposit_percent, s.status != "INACTIVE", s.status == "MAINTENANCE")
    raise bad_request("type must be TURF or GAMING")


def _sessions():
    return list(SessionCategory.objects.filter(is_active=True))


def _rules(cfg: ResourceConfig):
    return list(PriceRule.objects.filter(resource_type=cfg.type, is_active=True).filter(Q(resource_id="") | Q(resource_id=cfg.id)))


def _specials(cfg: ResourceConfig, dates):
    rows = SpecialDate.objects.filter(date__in=dates)
    return [r for r in rows if (not r.resource_type or r.resource_type == cfg.type) and (not r.resource_id or r.resource_id == cfg.id)]


# ───────── Availability ─────────


def get_availability(type_: str, rid, d: date, hold_token: str | None = None, at: datetime | None = None) -> dict:
    at = at or now()
    cfg = load_resource(type_, rid)
    sessions = _sessions()
    rules = _rules(cfg)
    grid = generate_grid(cfg, d)
    w_start = grid[0].starts_at if grid else at
    w_end = grid[-1].ends_at if grid else at
    occ = list(SlotOccupancy.objects.filter(resource_key=cfg.key, starts_at__lt=w_end, ends_at__gt=w_start).select_related("booking"))
    maint = list(MaintenanceWindow.objects.filter(resource_type=cfg.type, resource_id=cfg.id, starts_at__lt=w_end, ends_at__gt=w_start))
    special = _specials(cfg, [d, d + timedelta(days=1)])
    max_date = today() + timedelta(days=cfg.advance_days)
    blackout = next((s for s in special if s.type == "BLACKOUT" and s.date == d), None)

    slots = []
    for g in grid:
        cal = local_date_of(g.starts_at)
        per_hour, amount, label, _ = price_slot(g.starts_at, cfg.slot_minutes, cfg.base_price, rules, [s for s in special if s.date == cal])
        sess = classify_session(g.start_minute, sessions)
        status, mine = "AVAILABLE", False
        if not cfg.is_active or blackout or d > max_date or g.starts_at <= at:
            status = "UNAVAILABLE"
        if cfg.under_maintenance or any(overlaps(g.starts_at, g.ends_at, m.starts_at, m.ends_at) for m in maint):
            status = "MAINTENANCE"
        if status == "AVAILABLE":
            for o in occ:
                if not overlaps(g.starts_at, g.ends_at, o.starts_at, o.ends_at):
                    continue
                if o.kind == "HOLD":
                    if o.expires_at and o.expires_at <= at:
                        continue
                    if hold_token and o.hold_token == hold_token:
                        mine = True
                        continue
                    status = "PENDING"
                elif o.kind == "MAINTENANCE":
                    status = "MAINTENANCE"
                else:
                    status = "PENDING" if o.booking and o.booking.status in PENDING_STATUSES else "BOOKED"
                break
        slots.append({
            "startsAt": g.starts_at.isoformat().replace("+00:00", "Z"),
            "endsAt": g.ends_at.isoformat().replace("+00:00", "Z"),
            "startMinute": g.start_minute,
            "label": slot_label(g.start_minute),
            "sessionKey": sess.key if sess else None,
            "status": status,
            "pricePerHour": per_hour,
            "price": amount,
            "priceLabel": label,
            "heldByMe": mine,
        })
    return {
        "resource": {"type": cfg.type, "id": cfg.id, "name": cfg.name, "slotMinutes": cfg.slot_minutes, "minSlots": cfg.min_slots, "maxSlots": cfg.max_slots, "depositPercent": cfg.deposit_percent, "basePricePerHour": cfg.base_price},
        "date": d.isoformat(),
        "sessions": [{"key": s.key, "name": s.name, "nameBn": s.name_bn, "startMinute": s.start_minute, "endMinute": s.end_minute} for s in sessions],
        "blackout": blackout.name if blackout else None,
        "maxDate": max_date.isoformat(),
        "slots": slots,
    }


# ───────── Quotes ─────────


@dataclass
class Quote:
    cfg: ResourceConfig
    slots: list
    items: list = field(default_factory=list)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    duration_minutes: int = 0
    subtotal: int = 0
    discount: int = 0
    total: int = 0
    deposit_required: int = 0
    coupon: Coupon | None = None
    coupon_error: str | None = None

    def as_dict(self):
        return {
            "startsAt": self.starts_at.isoformat(), "endsAt": self.ends_at.isoformat(), "durationMinutes": self.duration_minutes,
            "items": [{"startsAt": i["starts_at"].isoformat(), "endsAt": i["ends_at"].isoformat(), "sessionKey": i["session_key"], "priceLabel": i["price_label"], "unitPrice": i["unit_price"], "amount": i["amount"]} for i in self.items],
            "subtotal": self.subtotal, "discount": self.discount, "total": self.total, "depositRequired": self.deposit_required,
            "coupon": {"id": self.coupon.pk, "code": self.coupon.code} if self.coupon else None, "couponError": self.coupon_error,
        }


def quote(type_: str, rid, d: date, slot_starts: list[str], coupon_code: str | None = None, customer_phone: str | None = None, game_id=None, cfg: ResourceConfig | None = None) -> Quote:
    cfg = cfg or load_resource(type_, rid)
    if type_ == "GAMING" and game_id:
        game = Game.objects.filter(pk=game_id, is_active=True, setups__pk=cfg.id).first()
        if not game:
            raise bad_request("This game is not available on the selected setup")
        if game.hourly_rate:
            cfg.base_price = game.hourly_rate
    grid = generate_grid(cfg, d)
    sel, err = validate_selection(grid, slot_starts, cfg)
    if err:
        raise bad_request(err)
    sessions, rules = _sessions(), _rules(cfg)
    special = _specials(cfg, [d, d + timedelta(days=1)])
    q = Quote(cfg=cfg, slots=sel)
    for g in sel:
        cal = local_date_of(g.starts_at)
        per_hour, amount, label, _ = price_slot(g.starts_at, cfg.slot_minutes, cfg.base_price, rules, [s for s in special if s.date == cal])
        sess = classify_session(g.start_minute, sessions)
        q.items.append({"starts_at": g.starts_at, "ends_at": g.ends_at, "session_key": sess.key if sess else "", "price_label": label, "unit_price": per_hour, "amount": amount})
    q.subtotal = sum(i["amount"] for i in q.items)
    if coupon_code:
        from .models import Customer

        c = Coupon.objects.filter(code=coupon_code.strip().upper()).first()
        if not c:
            q.coupon_error = "Coupon not found"
        else:
            tags, exceeded = [], False
            cust = Customer.objects.filter(phone=customer_phone).first() if customer_phone else None
            if cust:
                tags = cust.tag_list + (["VIP"] if cust.status == "VIP" else [])
                if c.per_customer_limit is not None:
                    used = Booking.objects.filter(coupon=c, customer=cust).exclude(status__in=RELEASING_STATUSES).count()
                    exceeded = used >= c.per_customer_limit
            if exceeded:
                q.coupon_error = "You have already used this coupon"
            else:
                disc, err = evaluate_coupon(c, q.subtotal, type_, cfg.id, tags)
                if err:
                    q.coupon_error = err
                else:
                    q.discount, q.coupon = disc, c
    q.total = q.subtotal - q.discount
    q.starts_at, q.ends_at = sel[0].starts_at, sel[-1].ends_at
    q.duration_minutes = int((q.ends_at - q.starts_at).total_seconds() // 60)
    q.deposit_required = percent_of(q.total, cfg.deposit_percent)
    return q


# ───────── Locking ─────────


def _occupy(cfg: ResourceConfig, slots, *, kind: str, hold_token: str = "", expires_at=None, booking=None, reuse_token: str | None = None, ignore_booking_id=None):
    """Must run inside transaction.atomic() after load_resource(lock=True)."""
    t = now()
    start, end = slots[0].starts_at, slots[-1].ends_at
    SlotOccupancy.objects.filter(resource_key=cfg.key, kind="HOLD", expires_at__lte=t, starts_at__lt=end, ends_at__gt=start).delete()
    if reuse_token:
        SlotOccupancy.objects.filter(resource_key=cfg.key, hold_token=reuse_token).delete()
    clash = SlotOccupancy.objects.filter(resource_key=cfg.key, starts_at__lt=end, ends_at__gt=start)
    if ignore_booking_id:
        clash = clash.exclude(booking_id=ignore_booking_id)
    if clash.exists():
        raise conflict(TAKEN)
    try:
        with transaction.atomic():
            SlotOccupancy.objects.bulk_create([
                SlotOccupancy(resource_key=cfg.key, starts_at=s.starts_at, ends_at=s.ends_at, kind=kind, hold_token=hold_token, expires_at=expires_at, booking=booking)
                for s in slots
            ])
    except IntegrityError:
        raise conflict(TAKEN)


def _assert_bookable(cfg: ResourceConfig, starts_at, ends_at, d: date, staff_override=False):
    if not cfg.is_active:
        raise bad_request(f"{cfg.name} is not accepting bookings")
    if cfg.under_maintenance:
        raise bad_request(f"{cfg.name} is under maintenance")
    if not staff_override and starts_at <= now():
        raise bad_request("You cannot book a time in the past")
    if not staff_override and d > today() + timedelta(days=cfg.advance_days):
        raise bad_request(f"Bookings open {cfg.advance_days} days in advance")
    if MaintenanceWindow.objects.filter(resource_type=cfg.type, resource_id=cfg.id, starts_at__lt=ends_at, ends_at__gt=starts_at).exists():
        raise bad_request(f"{cfg.name} is under maintenance during this time")
    b = SpecialDate.objects.filter(date=d, type="BLACKOUT").filter(Q(resource_type="") | Q(resource_type=cfg.type, resource_id="") | Q(resource_type=cfg.type, resource_id=cfg.id)).first()
    if b:
        raise bad_request(f"Closed on this date: {b.name}")


def create_hold(type_: str, rid, d: date, slot_starts: list[str], previous_token: str | None = None) -> dict:
    minutes = int(get_setting("booking.holdMinutes"))
    token = previous_token if previous_token and 20 <= len(previous_token) <= 64 and previous_token.replace("-", "").replace("_", "").isalnum() else secrets.token_urlsafe(18)
    expires = now() + timedelta(minutes=minutes)
    with transaction.atomic():
        cfg = load_resource(type_, rid, lock=True)
        q = quote(type_, rid, d, slot_starts, cfg=cfg)
        _assert_bookable(cfg, q.starts_at, q.ends_at, d)
        _occupy(cfg, q.slots, kind="HOLD", hold_token=token, expires_at=expires, reuse_token=token)
    return {"holdToken": token, "expiresAt": expires.isoformat(), "holdMinutes": minutes}


def release_hold(token: str) -> None:
    SlotOccupancy.objects.filter(kind="HOLD", hold_token=token).delete()


def purge_expired_holds() -> int:
    return SlotOccupancy.objects.filter(kind="HOLD", expires_at__lte=now()).delete()[0]


# ───────── Create ─────────


def create_booking(*, type_: str, rid, d: date, slot_starts: list[str], customer: dict, payment_method: str, game_id=None, players=None, coupon_code=None,
                   payment_reference=None, customer_note="", hold_token=None, source="WEB", actor=None, initial_status=None, staff_override=False) -> Booking:
    from apps.notifications.services import notify

    if actor is None and payment_method not in get_setting("booking.allowedMethods"):
        raise bad_request("This payment method is not available")
    auto_cash = bool(get_setting("booking.autoConfirmCash"))
    with transaction.atomic():
        cfg = load_resource(type_, rid, lock=True)
        cust = upsert_customer(customer)
        if cust.status == "BLOCKED":
            raise AppError("BLOCKED", "This phone number cannot make online bookings. Please contact us.", 403)
        q = quote(type_, rid, d, slot_starts, coupon_code, cust.phone, game_id, cfg=cfg)
        if coupon_code and q.coupon_error:
            raise bad_request(q.coupon_error)
        _assert_bookable(cfg, q.starts_at, q.ends_at, d, staff_override)
        game = Game.objects.filter(pk=game_id).first() if (type_ == "GAMING" and game_id) else None
        status = initial_status or ("CONFIRMED" if (q.deposit_required == 0 and payment_method == "CASH" and auto_cash) else "PENDING" if payment_method == "CASH" else "AWAITING_PAYMENT")
        prefix = "TF" if type_ == "TURF" else "GM"
        code = human_code(prefix)
        while Booking.objects.filter(code=code).exists():
            code = human_code(prefix, 7)
        b = Booking.objects.create(
            code=code, type=type_, resource_id=cfg.id, resource_name=cfg.name, game=game, game_name=game.name if game else "",
            customer=cust, local_date=d, starts_at=q.starts_at, ends_at=q.ends_at, duration_minutes=q.duration_minutes, status=status,
            source=source, players=players, subtotal=q.subtotal, discount=q.discount, total=q.total, deposit_required=q.deposit_required,
            coupon=q.coupon, customer_note=(customer_note or "")[:500], created_by=actor,
        )
        BookingItem.objects.bulk_create([BookingItem(booking=b, **i) for i in q.items])
        BookingStatusHistory.objects.create(booking=b, to_status=status, actor=actor, note="Booking created")
        _occupy(cfg, q.slots, kind="BOOKING", booking=b, reuse_token=hold_token)
        if q.coupon:
            Coupon.objects.filter(pk=q.coupon.pk).update(used_count=F("used_count") + 1)
        if payment_reference and payment_method != "CASH":
            from .models import Payment

            Payment.objects.create(booking=b, customer=cust, amount=q.deposit_required or q.total, method=payment_method, status="PENDING_VERIFICATION",
                                   transaction_id=payment_reference[:64], receipt_no=human_code("RC", 8), note="Submitted by customer at checkout")
        log_activity(cust, "BOOKING_CREATED", f"Booked {cfg.name} ({code})", b.pk)
        if actor:
            audit(actor, "booking.create", "Booking", b.pk, {"code": code, "source": source})
    ev = ("gaming.confirmed" if type_ == "GAMING" else "booking.confirmed") if status == "CONFIRMED" else "booking.received"
    notify(ev, booking=b)
    notify("admin.new_booking", booking=b)
    schedule_reminder(b)
    from apps.integrations.webhooks import emit

    emit("booking.created", {"id": b.pk, "code": b.code, "type": b.type, "startsAt": b.starts_at.isoformat(), "total": b.total})
    return b


# ───────── Lifecycle ─────────

STATUS_EVENT = {"CONFIRMED": "booking.confirmed", "REJECTED": "booking.rejected", "CANCELLED": "booking.cancelled", "REFUNDED": "refund.completed"}


def payment_status_for(total: int, paid: int, refunded: int) -> str:
    if refunded > 0 and refunded >= paid:
        return "REFUNDED"
    net = paid - refunded
    if net <= 0:
        return "UNPAID"
    return "PAID" if net >= total else "PARTIAL"


def change_status(booking_id, to: str, actor=None, note: str = "") -> Booking:
    from apps.notifications.services import notify

    with transaction.atomic():
        b = Booking.objects.select_for_update().filter(pk=booking_id).first()
        if not b:
            raise not_found("Booking")
        if b.status == to:
            return b
        if not can_transition(b.status, to):
            raise bad_request(f"Cannot change status from {b.status} to {to}")
        frm, t = b.status, now()
        b.status = to
        if to == "CHECKED_IN":
            b.checked_in_at = t
        if to == "COMPLETED":
            b.completed_at = t
        if to in ("CANCELLED", "REJECTED"):
            b.cancelled_at, b.cancel_reason = t, (note or "")[:500]
        if to == "REFUNDED":
            b.payment_status = "REFUNDED"
        if to == "REFUND_PENDING":
            b.payment_status = "REFUND_PENDING"
        b.save()
        if to in RELEASING_STATUSES:
            SlotOccupancy.objects.filter(booking=b).delete()
            if b.coupon_id:
                Coupon.objects.filter(pk=b.coupon_id, used_count__gt=0).update(used_count=F("used_count") - 1)
        BookingStatusHistory.objects.create(booking=b, from_status=frm, to_status=to, actor=actor, note=(note or "")[:500])
        log_activity(b.customer, f"BOOKING_{to}", f"{b.code} → {to.replace('_', ' ').lower()}", b.pk)
        if actor:
            audit(actor, "booking.status", "Booking", b.pk, {"from": frm, "to": to, "note": note})
    ev = "gaming.confirmed" if (b.type == "GAMING" and to == "CONFIRMED") else STATUS_EVENT.get(to)
    if ev:
        notify(ev, booking=b)
    if to == "CONFIRMED":
        schedule_reminder(b)
    from apps.integrations.webhooks import emit

    emit("booking.status_changed", {"id": b.pk, "code": b.code, "from": frm, "to": to})
    return b


def customer_cancel(booking_id, customer_id, reason="") -> Booking:
    b = Booking.objects.filter(pk=booking_id, customer_id=customer_id).first()
    if not b:
        raise not_found("Booking")
    try:
        hours = load_resource(b.type, b.resource_id).cancel_hours_before
    except AppError:
        hours = 12
    if (b.starts_at - now()).total_seconds() < hours * 3600:
        raise bad_request(f"Bookings can only be cancelled up to {hours} hours before the start time. Please call us.")
    if not can_transition(b.status, "CANCELLED"):
        raise bad_request("This booking can no longer be cancelled")
    b = change_status(b.pk, "CANCELLED", None, reason or "Cancelled by customer")
    if b.amount_paid > 0:
        b = change_status(b.pk, "REFUND_PENDING", None, "Auto: paid booking cancelled")
    return b


def reschedule(booking_id, d: date, slot_starts: list[str], *, actor=None, customer_id=None, resource_id=None) -> Booking:
    from apps.notifications.services import notify

    b = Booking.objects.filter(pk=booking_id).first()
    if not b or (customer_id and b.customer_id != customer_id):
        raise not_found("Booking")
    if b.status not in CHANGEABLE:
        raise bad_request("This booking cannot be rescheduled")
    rid = resource_id or b.resource_id
    if customer_id:
        try:
            hours = load_resource(b.type, b.resource_id).cancel_hours_before
        except AppError:
            hours = 12
        if (b.starts_at - now()).total_seconds() < hours * 3600:
            raise bad_request(f"Rescheduling closes {hours} hours before start")
    old_start = b.starts_at
    with transaction.atomic():
        cfg = load_resource(b.type, rid, lock=True)
        b = Booking.objects.select_for_update().get(pk=booking_id)
        q = quote(b.type, rid, d, slot_starts, game_id=b.game_id, cfg=cfg)
        _assert_bookable(cfg, q.starts_at, q.ends_at, d, staff_override=bool(actor))
        SlotOccupancy.objects.filter(booking=b).delete()
        _occupy(cfg, q.slots, kind="BOOKING", booking=b)
        b.items.all().delete()
        BookingItem.objects.bulk_create([BookingItem(booking=b, **i) for i in q.items])
        discount = min(b.discount, q.subtotal)  # keep the originally agreed discount
        b.resource_id, b.resource_name, b.local_date = cfg.id, cfg.name, d
        b.starts_at, b.ends_at, b.duration_minutes = q.starts_at, q.ends_at, q.duration_minutes
        b.subtotal, b.discount, b.total = q.subtotal, discount, q.subtotal - discount
        b.deposit_required = percent_of(b.total, cfg.deposit_percent)
        b.payment_status = payment_status_for(b.total, b.amount_paid, b.amount_refunded)
        b.save()
        BookingStatusHistory.objects.create(booking=b, from_status=b.status, to_status=b.status, actor=actor, note=f"Rescheduled from {old_start.isoformat()}")
        log_activity(b.customer, "BOOKING_RESCHEDULED", f"{b.code} rescheduled", b.pk)
        if actor:
            audit(actor, "booking.reschedule", "Booking", b.pk, {"from": old_start.isoformat(), "to": q.starts_at.isoformat()})
    notify("booking.rescheduled", booking=b)
    schedule_reminder(b)
    return b


def schedule_reminder(b: Booking) -> None:
    from apps.notifications.queue import enqueue

    if b.status not in ACTIVE_STATUSES:
        return
    run_at = b.starts_at - timedelta(hours=int(get_setting("booking.reminderHoursBefore")))
    if run_at <= now():
        return
    # unique key includes the start time: a reschedule creates a fresh reminder and the old one no-ops.
    enqueue("booking.reminder", {"bookingId": b.pk, "startsAt": b.starts_at.isoformat()}, run_at=run_at, unique_key=f"reminder:{b.pk}:{int(b.starts_at.timestamp())}")
