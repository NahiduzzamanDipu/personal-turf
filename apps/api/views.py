from datetime import date
from pathlib import Path

from django.db import transaction
from django.db.models import Q
from django.http import FileResponse

from apps.bookings import engine
from apps.bookings.access import access_token, authorize
from apps.bookings.customers import upsert_customer
from apps.bookings.models import Booking
from apps.bookings.payments import record_payment, verify_payment
from apps.catalog.models import ContactMessage, Event, EventRegistration
from apps.cctv.models import FootageAccessLog, FootageFile, FootageRequest
from apps.cctv.services import create_request, private_path, signed_url, verify_file_token
from apps.core.errors import AppError, bad_request, conflict, forbidden, not_found
from apps.core.services import client_ip, get_setting, rate_limit
from apps.core.timeutil import today
from apps.core.utils import normalize_bd_phone
from apps.notifications.services import notify

from . import forms as F
from .base import api, body, fail, ok, validate


# ───────── Public booking ─────────


@api(["GET"])
def availability(request):
    t = request.GET.get("type")
    if t not in ("TURF", "GAMING"):
        raise bad_request("type must be TURF or GAMING")
    rid = request.GET.get("resourceId") or ""
    try:
        d = date.fromisoformat(request.GET.get("date") or today().isoformat())
    except ValueError:
        raise bad_request("Invalid date")
    return ok(engine.get_availability(t, rid, d, hold_token=request.GET.get("holdToken")))


@api(["POST", "DELETE"])
def holds(request):
    if request.method == "DELETE":
        if request.GET.get("token"):
            engine.release_hold(request.GET["token"])
        return ok({"released": True})
    rate_limit(f"hold:{client_ip(request)}", 30, 600)
    d = validate(F.HoldForm, body(request))
    return ok(engine.create_hold(d["type"], d["resourceId"], d["date"], d["slotStarts"], d.get("previousToken")), 201)


@api(["POST"])
def quote(request):
    d = validate(F.QuoteForm, body(request))
    q = engine.quote(d["type"], d["resourceId"], d["date"], d["slotStarts"], d.get("couponCode") or None, normalize_bd_phone(d.get("phone")), d.get("gameId") or None)
    return ok(q.as_dict())


@api(["POST"])
def bookings(request):
    data = body(request)
    d = validate(F.BookingForm, data)
    cust = validate(F.CustomerForm, data.get("customer") or {})
    u = request.user
    is_staff = u.is_authenticated and u.is_staff_member
    if is_staff and not u.can("gaming.manage_bookings" if d["type"] == "GAMING" else "bookings.create"):
        raise forbidden()
    if not is_staff:
        rate_limit(f"book:ip:{client_ip(request)}", 12, 3600)
        rate_limit(f"book:phone:{''.join(c for c in cust['phone'] if c.isdigit())[-10:]}", 6, 3600)
        if get_setting("booking.requireAccount") and not u.is_authenticated:
            raise AppError("UNAUTHORIZED", "Please sign in to book", 401)
    b = engine.create_booking(
        type_=d["type"], rid=d["resourceId"], d=d["date"], slot_starts=d["slotStarts"], game_id=d.get("gameId") or None, players=d.get("players"),
        coupon_code=d.get("couponCode") or None, customer={**cust, "user": u if (u.is_authenticated and not is_staff) else None},
        payment_method=d["paymentMethod"], payment_reference=d.get("paymentReference") or None, customer_note=d.get("customerNote") or "",
        hold_token=d.get("holdToken") or None, source=(d.get("source") or "ADMIN") if is_staff else "WEB", actor=u if is_staff else None,
        initial_status=(d.get("initialStatus") or None) if is_staff else None, staff_override=is_staff,
    )
    return ok({"id": b.pk, "code": b.code, "status": b.status, "access": access_token(b)}, 201)


@api(["POST"])
def lookup(request):
    rate_limit(f"lookup:{client_ip(request)}", 10, 600)
    d = validate(F.LookupForm, body(request))
    phone = normalize_bd_phone(d["phone"])
    b = Booking.objects.select_related("customer").filter(code=d["code"].strip().upper()).first()
    if not b or not phone or b.customer.phone != phone:
        raise not_found("Booking")  # same error either way: no enumeration
    return ok({"id": b.pk, "access": access_token(b, 60 * 60 * 24 * 7)})


@api(["POST"])
def booking_cancel(request, pk):
    data = body(request)
    kind, b = authorize(request, pk, data.get("access"))
    if kind != "owner":
        raise forbidden("Use the staff panel to cancel on behalf of a customer")
    return ok({"status": engine.customer_cancel(b.pk, b.customer_id, (data.get("reason") or "")[:300]).status})


@api(["POST"])
def booking_reschedule(request, pk):
    d = validate(F.RescheduleForm, body(request))
    kind, b = authorize(request, pk, d.get("access"))
    if kind == "staff":
        if not request.user.can("gaming.manage_bookings" if b.type == "GAMING" else "bookings.edit"):
            raise forbidden()
        r = engine.reschedule(b.pk, d["date"], d["slotStarts"], actor=request.user, resource_id=d.get("resourceId") or None)
    else:
        r = engine.reschedule(b.pk, d["date"], d["slotStarts"], customer_id=b.customer_id)
    return ok({"id": r.pk, "startsAt": r.starts_at.isoformat()})


@api(["POST"])
def booking_footage(request, pk):
    rate_limit(f"footage:{client_ip(request)}", 10, 3600)
    d = validate(F.FootageForm, body(request))
    kind, b = authorize(request, pk, d.get("access"))
    if kind != "owner":
        raise forbidden("Only the customer who made the booking can request footage")
    fr = create_request(b, b.customer_id, d["segment"], d.get("customStart"), d.get("customEnd"), d.get("channelIds"), d.get("note") or "")
    return ok({"id": fr.pk, "status": fr.status}, 201)


@api(["POST"])
def footage_link(request, pk):
    data = body(request)
    fr = FootageRequest.objects.filter(pk=pk).first() if str(pk).isdigit() else None
    if not fr:
        raise not_found("Footage")
    kind, b = authorize(request, fr.booking_id, data.get("access"))
    if kind == "staff" and not request.user.can("cctv.requests"):
        raise forbidden()
    if kind == "owner" and b.customer_id != fr.customer_id:
        raise not_found("Footage")
    from apps.core.timeutil import now

    files = list(fr.files.filter(expires_at__gt=now()).order_by("created_at"))
    if fr.status != "READY" or not files:
        raise bad_request("Footage is not ready or the link has expired")
    who = f"user:{request.user.pk}" if kind == "staff" else f"customer:{fr.customer_id}"
    FootageAccessLog.objects.create(request=fr, file=files[0], actor=who, action="VIEW_LINK", ip=client_ip(request))
    return ok({"url": signed_url(files[0].pk, who), "files": [{"id": f.pk, "url": signed_url(f.pk, who)} for f in files]})


def footage_file(request, pk):
    """Streams a footage clip; requires a valid signed token bound to this file id."""
    from apps.core.timeutil import now

    data = verify_file_token(pk, request.GET.get("t"))
    if not data:
        return fail("LINK_EXPIRED", "This download link is invalid or has expired", 403)
    f = FootageFile.objects.filter(pk=pk, expires_at__gt=now()).first()
    if not f:
        return fail("NOT_FOUND", "Footage not found or expired", 404)
    path = private_path(f.storage_key)
    if not path.exists():
        return fail("NOT_FOUND", "Footage file is missing", 404)
    FootageAccessLog.objects.create(request_id=f.request_id, file=f, actor=data["a"], action="DOWNLOAD", ip=client_ip(request))
    resp = FileResponse(open(path, "rb"), content_type=f.mime_type, as_attachment=True, filename=f"match-{f.request_id}{Path(f.storage_key).suffix}")
    resp["Cache-Control"] = "private, no-store"
    return resp


# ───────── Public content ─────────


@api(["POST"])
def contact(request):
    rate_limit(f"contact:{client_ip(request)}", 5, 3600)
    d = validate(F.ContactForm, body(request))
    phone = normalize_bd_phone(d["phone"])
    if not phone:
        raise AppError("VALIDATION_ERROR", "Enter a valid mobile number", 422, {"phone": ["Enter a valid mobile number"]})
    m = ContactMessage.objects.create(name=d["name"], phone=phone, email=d.get("email") or "", message=d["message"])
    notify("admin.alert", extra=f"New contact message from {d['name']} ({phone})", dedupe=f":contact:{m.pk}")
    return ok({"id": m.pk}, 201)


@api(["POST"])
def event_register(request, pk):
    rate_limit(f"event:{client_ip(request)}", 10, 3600)
    d = validate(F.EventRegisterForm, body(request))
    from apps.core.timeutil import now

    with transaction.atomic():
        e = Event.objects.select_for_update().filter(pk=pk).exclude(status="DRAFT").first()
        if not e:
            raise not_found("Event")
        if e.status != "OPEN" or not e.registration_open or (e.registration_deadline and e.registration_deadline < now()):
            raise bad_request("Registration is closed")
        if e.team_based and not d.get("teamName"):
            raise AppError("VALIDATION_ERROR", "Team name is required", 422, {"teamName": ["Team name is required"]})
        if e.participant_limit is not None and e.registrations.exclude(status="CANCELLED").count() >= e.participant_limit:
            raise bad_request("This event is full")
        u = request.user
        cust = upsert_customer({"name": d["name"], "phone": d["phone"], "user": u if (u.is_authenticated and not u.is_staff_member) else None})
        existing = EventRegistration.objects.filter(event=e, customer=cust).first()
        if existing and existing.status != "CANCELLED":
            raise conflict("You're already registered for this event")
        if existing:
            existing.status, existing.team_name, existing.members = "PENDING", d.get("teamName") or "", d.get("members") or ""
            existing.save()
            reg = existing
        else:
            reg = EventRegistration.objects.create(event=e, customer=cust, team_name=d.get("teamName") or "", members=d.get("members") or "")
    notify("event.registered", registration=reg)
    return ok({"id": reg.pk}, 201)


# ───────── Staff / API-key endpoints ─────────


def _booking_json(b: Booking):
    return {"id": b.pk, "code": b.code, "type": b.type, "resourceId": b.resource_id, "resourceName": b.resource_name, "gameName": b.game_name or None,
            "customer": {"id": b.customer_id, "name": b.customer.name, "phone": b.customer.phone}, "localDate": b.local_date.isoformat(),
            "startsAt": b.starts_at.isoformat(), "endsAt": b.ends_at.isoformat(), "status": b.status, "paymentStatus": b.payment_status,
            "total": b.total, "amountPaid": b.amount_paid, "amountRefunded": b.amount_refunded, "due": b.due, "source": b.source}


@api(["GET"], perms=["bookings.view", "gaming.view"])
def admin_bookings(request):
    qs = Booking.objects.select_related("customer").order_by("-starts_at")
    g = request.GET
    if not request.user.can("bookings.view"):
        qs = qs.filter(type="GAMING")
    for key, field in (("type", "type"), ("status", "status"), ("payment", "payment_status"), ("resourceId", "resource_id")):
        if g.get(key):
            qs = qs.filter(**{field: g[key]})
    if g.get("from"):
        try:
            qs = qs.filter(local_date__gte=date.fromisoformat(g["from"]))
        except ValueError:
            raise bad_request("Invalid 'from' date")
    if g.get("to"):
        try:
            qs = qs.filter(local_date__lte=date.fromisoformat(g["to"]))
        except ValueError:
            raise bad_request("Invalid 'to' date")
    if g.get("q"):
        qs = qs.filter(Q(code__icontains=g["q"]) | Q(customer__name__icontains=g["q"]) | Q(customer__phone__icontains=g["q"][-10:]))
    try:
        page = max(1, int(g.get("page") or 1))
        size = max(1, min(100, int(g.get("pageSize") or 30)))
    except ValueError:
        raise bad_request("Invalid pagination parameters")
    total = qs.count()
    return ok({"total": total, "page": page, "rows": [_booking_json(b) for b in qs[(page - 1) * size: page * size]]})


@api(["GET"], perms=["bookings.view", "gaming.view"])
def admin_booking(request, pk):
    kind, b = authorize(request, pk)
    return ok({**_booking_json(b), "history": list(b.history.values("from_status", "to_status", "note", "created_at")), "payments": list(b.payments.values("receipt_no", "amount", "method", "status", "transaction_id", "created_at"))})


PERM_FOR = {"CANCELLED": "bookings.cancel", "REJECTED": "bookings.cancel", "CHECKED_IN": "bookings.checkin", "IN_PROGRESS": "bookings.checkin",
            "COMPLETED": "bookings.checkin", "NO_SHOW": "bookings.checkin", "REFUND_PENDING": "payments.refund", "REFUNDED": "payments.refund"}


@api(["POST"], staff=True)
def admin_booking_status(request, pk):
    d = validate(F.StatusForm, body(request))
    b = Booking.objects.filter(pk=pk).first()
    if not b:
        raise not_found("Booking")
    need = "gaming.manage_bookings" if b.type == "GAMING" and d["to"] not in ("REFUND_PENDING", "REFUNDED") else PERM_FOR.get(d["to"], "bookings.edit")
    if not request.user.can(need):
        raise forbidden()
    return ok({"status": engine.change_status(b.pk, d["to"], request.user, d.get("note") or "").status})


@api(["POST"], perms=["payments.record"])
def admin_booking_payment(request, pk):
    d = validate(F.PaymentForm, body(request))
    p = record_payment(pk, d["amount"], d["method"], request.user, d.get("transactionId") or "", d.get("note") or "")
    return ok({"id": p.pk, "receiptNo": p.receipt_no}, 201)


@api(["POST"], perms=["payments.record"])
def admin_payment_verify(request, pk):
    data = body(request)
    approve = data.get("approve")
    if not isinstance(approve, bool):
        raise bad_request("approve must be true or false")
    b = verify_payment(pk, request.user, approve, (data.get("note") or "")[:300])
    return ok({"bookingStatus": b.status, "paymentStatus": b.payment_status})


@api(["GET"], staff=True)
def admin_resources(request):
    from apps.catalog.models import Facility, GamingSetup

    return ok({"turfs": list(Facility.objects.filter(is_bookable=True).values("id", "name", "slug", "is_active")),
               "setups": list(GamingSetup.objects.values("id", "name", "slug", "status"))})
