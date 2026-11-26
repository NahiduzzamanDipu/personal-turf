import csv
from datetime import date, timedelta

from django.contrib import messages
from django.core.paginator import Paginator
from django.db.models import Count, Max, Q, Sum
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.http import require_POST

from apps.accounts.decorators import staff_required
from apps.bookings import engine
from apps.bookings.customers import customer_stats, log_activity
from apps.bookings.models import METHOD_LABEL, PAYMENT_METHODS, Booking, Customer, Payment, Refund
from apps.bookings.payments import complete_refund, create_refund, record_payment, verify_payment
from apps.bookings.status import BOOKING_STATUSES, STATUS_LABEL, TRANSITIONS
from apps.catalog.models import Facility, GamingSetup
from apps.core.errors import AppError
from apps.core.services import audit, get_settings
from apps.core.timeutil import fmt_date, fmt_time, local_date_of, local_minute_of, local_to_utc, now, safe_date, today, weekday_sun0
from apps.core.utils import csv_safe, fmt_bdt
from apps.web.views import gaming_resources, turf_resources

from . import stats


def _types(user):
    t = []
    if user.can("bookings.view"):
        t.append("TURF")
    if user.can("gaming.view", "bookings.view"):
        t.append("GAMING")
    return t


def _run(request, fn, ok_msg):
    try:
        fn()
        messages.success(request, ok_msg)
    except AppError as e:
        messages.error(request, e.message)


# ───────── Dashboard ─────────


@staff_required("dashboard.view")
def dashboard(request):
    u = request.user
    fin = u.can("reports.financial", "payments.view")
    d_from, d_to = stats.default_range(14)
    series = stats.daily(d_from, d_to)
    rep = stats.report(*stats.default_range(30))
    h = (now().hour + 6) % 24
    return render(request, "panel/dashboard.html", {
        "s": stats.dashboard(), "fin": fin, "bars": stats.chart(series, "revenue" if fin else "bookings"), "rep": rep,
        "greeting": "morning" if h < 12 else "afternoon" if h < 18 else "evening", "today": today(),
    })


# ───────── Bookings ─────────


def _booking_filter(request):
    g = request.GET
    qs = Booking.objects.select_related("customer").filter(type__in=_types(request.user))
    for key, field in (("type", "type"), ("status", "status"), ("payment", "payment_status"), ("resource", "resource_id"), ("source", "source"), ("customer", "customer_id")):
        if g.get(key):
            qs = qs.filter(**{field: g[key]})
    if safe_date(g.get("from")):
        qs = qs.filter(local_date__gte=g["from"])
    if safe_date(g.get("to")):
        qs = qs.filter(local_date__lte=g["to"])
    q = g.get("q", "").strip()
    if q:
        digits = "".join(c for c in q if c.isdigit())
        cond = Q(code__icontains=q) | Q(customer__name__icontains=q) | Q(resource_name__icontains=q)
        if len(digits) >= 4:
            cond |= Q(customer__phone__contains=digits[-10:])
        qs = qs.filter(cond)
    return qs.order_by("starts_at" if (g.get("from") or g.get("to")) else "-starts_at")


@staff_required("bookings.view", "gaming.view")
def bookings(request):
    qs = _booking_filter(request)
    agg = qs.aggregate(t=Sum("total"), p=Sum("amount_paid"))
    resources = [(str(f.pk), f.name) for f in Facility.objects.filter(is_bookable=True)] + [(str(s.pk), s.name) for s in GamingSetup.objects.all()]
    return render(request, "panel/bookings.html", {
        "page": Paginator(qs, 30).get_page(request.GET.get("page")), "sum_total": agg["t"] or 0, "sum_paid": agg["p"] or 0,
        "statuses": [(s, STATUS_LABEL[s]) for s in BOOKING_STATUSES], "resources": resources, "types": _types(request.user), "g": request.GET,
        "can_create": request.user.can("bookings.create", "gaming.manage_bookings"),
    })


@staff_required("bookings.view", "gaming.view")
def bookings_export(request):
    rows = _booking_filter(request)[:20000]
    resp = HttpResponse(content_type="text/csv; charset=utf-8")
    resp["Content-Disposition"] = f'attachment; filename="bookings-{today().isoformat()}.csv"'
    resp.write("﻿")
    w = csv.writer(resp)
    w.writerow(["Booking ID", "Type", "Resource", "Game", "Date", "Start", "End", "Minutes", "Customer", "Phone", "Status", "Payment", "Subtotal", "Discount", "Total", "Paid", "Refunded", "Due", "Source", "Created"])
    for b in rows:
        w.writerow([csv_safe(x) for x in [b.code, b.type, b.resource_name, b.game_name, fmt_date(b.starts_at), fmt_time(b.starts_at), fmt_time(b.ends_at), b.duration_minutes, b.customer.name, b.customer.phone, b.status, b.payment_status, b.subtotal, b.discount, b.total, b.amount_paid, b.amount_refunded, b.due, b.source, b.created_at.isoformat()]])
    audit(request.user, "bookings.export", "Booking", "", {"filters": dict(request.GET)})
    return resp


def _status_perm(user, b, to):
    if b.type == "GAMING" and to not in ("REFUND_PENDING", "REFUNDED"):
        return user.can("gaming.manage_bookings")
    need = {"CANCELLED": "bookings.cancel", "REJECTED": "bookings.cancel", "CHECKED_IN": "bookings.checkin", "IN_PROGRESS": "bookings.checkin", "COMPLETED": "bookings.checkin",
            "NO_SHOW": "bookings.checkin", "REFUND_PENDING": "payments.refund", "REFUNDED": "payments.refund"}.get(to, "bookings.edit")
    return user.can(need)


@staff_required("bookings.view", "gaming.view")
def booking_detail(request, pk):
    u = request.user
    b = get_object_or_404(Booking.objects.select_related("customer", "coupon"), pk=pk)
    if b.type not in _types(u):
        raise Http404
    if request.method == "POST":
        action = request.POST.get("action")
        if action == "status":
            to = request.POST.get("to", "")
            if not _status_perm(u, b, to):
                messages.error(request, "You don't have permission for this status change.")
            else:
                _run(request, lambda: engine.change_status(b.pk, to, u, request.POST.get("note", "")[:500]), f"Status changed to {STATUS_LABEL.get(to, to)}")
        elif action == "payment" and u.can("payments.record"):
            try:
                amount = int(request.POST.get("amount") or 0)
            except ValueError:
                amount = 0
            _run(request, lambda: record_payment(b.pk, amount, request.POST.get("method", "CASH"), u, request.POST.get("transaction_id", ""), request.POST.get("note", "")), "Payment recorded")
        elif action == "verify" and u.can("payments.record"):
            _run(request, lambda: verify_payment(request.POST.get("payment"), u, request.POST.get("approve") == "1"), "Payment updated")
        elif action == "refund" and u.can("payments.refund"):
            try:
                amount = int(request.POST.get("amount") or 0)
            except ValueError:
                amount = 0
            _run(request, lambda: create_refund(b.pk, amount, request.POST.get("method", "CASH"), u, request.POST.get("reason", ""), request.POST.get("complete") == "on"), "Refund saved")
        elif action == "refund_complete" and u.can("payments.refund"):
            _run(request, lambda: complete_refund(request.POST.get("refund"), u, request.POST.get("transaction_id", "")), "Refund completed")
        elif action == "note" and u.can("gaming.manage_bookings" if b.type == "GAMING" else "bookings.edit"):
            b.internal_note = request.POST.get("internal_note", "")[:2000]
            b.save(update_fields=["internal_note", "updated_at"])
            audit(u, "booking.note", "Booking", b.pk)
            messages.success(request, "Note saved")
        return redirect(f"/panel/bookings/{b.pk}/")
    status_perm = any(_status_perm(u, b, t) for t in TRANSITIONS.get(b.status, []))
    return render(request, "panel/booking_detail.html", {
        "b": b, "show_internal": True, "transitions": [(t, STATUS_LABEL[t]) for t in TRANSITIONS.get(b.status, []) if _status_perm(u, b, t)],
        "payments": b.payments.all(), "refunds": b.refunds.all(), "history": b.history.select_related("actor"), "footage": b.footage_requests.all(),
        "methods": [m for m in PAYMENT_METHODS if m[0] != "GATEWAY"], "can_pay": u.can("payments.record"), "can_refund": u.can("payments.refund"),
        "can_edit": u.can("gaming.manage_bookings" if b.type == "GAMING" else "bookings.edit"), "status_perm": status_perm,
        "reschedule_cfg": {"type": b.type, "resourceId": b.resource_id, "slotCount": b.items.count(), "bookingId": b.pk, "days": 60},
    })


@staff_required("bookings.create", "gaming.manage_bookings")
def booking_new(request):
    u = request.user
    kind = request.GET.get("type", "TURF" if u.can("bookings.create") else "GAMING")
    methods = [m for m, _ in PAYMENT_METHODS if m != "GATEWAY"]
    if kind == "GAMING" and u.can("gaming.manage_bookings"):
        flow = {"type": "GAMING", **gaming_resources(), "initialGameId": None, "methods": methods, "instructions": {}, "me": None, "days": 30}
    else:
        kind = "TURF"
        res = turf_resources()
        flow = {"type": "TURF", "resources": res, "initialResourceId": res[0]["id"] if res else None, "methods": methods, "instructions": {}, "me": None, "days": 60}
    return render(request, "panel/booking_new.html", {"flow": flow, "kind": kind, "admin": True, "can_turf": u.can("bookings.create"), "can_gaming": u.can("gaming.manage_bookings")})


# ───────── Calendar ─────────


TONE = {"PENDING": "orange", "AWAITING_PAYMENT": "orange", "CONFIRMED": "green", "RESERVED": "green", "CHECKED_IN": "blue", "IN_PROGRESS": "blue", "COMPLETED": "neon", "NO_SHOW": "red"}


@staff_required("bookings.view", "gaming.view")
def calendar(request):
    u = request.user
    d = safe_date(request.GET.get("date"), today())
    view = request.GET.get("view") if request.GET.get("view") in ("week", "month") else "day"
    t = request.GET.get("type", "")
    show_turf = "TURF" in _types(u) and t != "GAMING"
    show_gaming = "GAMING" in _types(u) and t != "TURF"
    resources = ([{"id": str(f.pk), "name": f.name, "type": "Turf"} for f in Facility.objects.filter(is_bookable=True, is_active=True)] if show_turf else []) + \
                ([{"id": str(s.pk), "name": s.name, "type": "Gaming"} for s in GamingSetup.objects.exclude(status="INACTIVE")] if show_gaming else [])
    if view == "week":
        start = d - timedelta(days=weekday_sun0(d))
        end = start + timedelta(days=6)
    elif view == "month":
        start = d.replace(day=1)
        end = (start + timedelta(days=32)).replace(day=1) - timedelta(days=1)
    else:
        start = end = d
    bks = list(Booking.objects.filter(resource_id__in=[r["id"] for r in resources], starts_at__gte=local_to_utc(start, 0), starts_at__lt=local_to_utc(end + timedelta(days=1), 360))
               .exclude(status__in=["CANCELLED", "REJECTED"]).select_related("customer").order_by("starts_at"))
    ctx = {"view": view, "d": d, "type": t, "start": start, "end": end, "today": today(), "can_create": u.can("bookings.create")}
    if view == "day":
        S, E = 360, 1620  # 6 AM → 3 AM next day
        ticks = [{"pct": round((m - S) * 100 / (E - S), 3), "m": m} for m in range(S, E + 1, 60)]
        rows = []
        for r in resources:
            blocks = []
            for b in [x for x in bks if x.resource_id == r["id"]]:
                m = local_minute_of(b.starts_at) + (1440 if local_date_of(b.starts_at) > d else 0)
                if m > E:
                    continue
                left = max(0, (m - S) * 100 / (E - S))
                blocks.append({"b": b, "left": round(left, 3), "width": round(min(100 - left, b.duration_minutes * 100 / (E - S)), 3), "tone": TONE.get(b.status, "gray")})
            rows.append({**r, "blocks": blocks})
        ctx.update(rows=rows, ticks=ticks, prev=d - timedelta(days=1), next=d + timedelta(days=1))
    elif view == "week":
        days = [start + timedelta(days=i) for i in range(7)]
        ctx.update(days=days, grid=[{**r, "cells": [[{"b": b, "tone": TONE.get(b.status, "gray")} for b in bks if b.resource_id == r["id"] and b.local_date == dd] for dd in days]} for r in resources],
                   prev=d - timedelta(days=7), next=d + timedelta(days=7))
    else:
        cells = [None] * weekday_sun0(start)
        for i in range((end - start).days + 1):
            dd = start + timedelta(days=i)
            lst = [b for b in bks if b.local_date == dd]
            cells.append({"d": dd, "n": len(lst), "rev": sum(b.total for b in lst)})
        ctx.update(cells=cells, prev=start - timedelta(days=1), next=end + timedelta(days=1), fin=u.can("payments.view"))
    return render(request, "panel/calendar.html", ctx)


# ───────── Gaming board ─────────


@staff_required("gaming.view")
def gaming(request):
    t = today()
    n = now()
    setups = list(GamingSetup.objects.exclude(status="INACTIVE").prefetch_related("games", "equipment"))
    bks = list(Booking.objects.filter(type="GAMING", starts_at__gte=local_to_utc(t, 0), starts_at__lt=local_to_utc(t + timedelta(days=1), 360)).exclude(status__in=["CANCELLED", "REJECTED"]).select_related("customer").order_by("starts_at"))
    for s in setups:
        s.current = next((b for b in bks if b.resource_id == str(s.pk) and b.starts_at <= n < b.ends_at), None)
        s.next_b = next((b for b in bks if b.resource_id == str(s.pk) and b.starts_at > n), None)
    top = Booking.objects.filter(type="GAMING", starts_at__gte=local_to_utc(t - timedelta(days=30), 0)).exclude(game_name="").exclude(status__in=["CANCELLED", "REJECTED"]).values("game_name").annotate(n=Count("id")).order_by("-n")[:5]
    rev = Payment.objects.filter(status="COMPLETED", booking__type="GAMING", created_at__gte=local_to_utc(t.replace(day=1), 0)).aggregate(s=Sum("amount"))["s"] or 0
    return render(request, "panel/gaming.html", {"setups": setups, "bookings": bks, "top": top, "rev": rev, "in_use": sum(1 for s in setups if s.current), "maint": sum(1 for s in setups if s.status == "MAINTENANCE"), "today": t})


# ───────── Customers ─────────


@staff_required("customers.view")
def customers(request):
    qs = Customer.objects.annotate(n=Count("bookings"), paid=Sum("bookings__amount_paid"), refunded=Sum("bookings__amount_refunded"), last=Max("bookings__starts_at")).order_by("-created_at")
    g = request.GET
    if g.get("status"):
        qs = qs.filter(status=g["status"])
    q = g.get("q", "").strip()
    if q:
        digits = "".join(c for c in q if c.isdigit())
        cond = Q(name__icontains=q) | Q(email__icontains=q)
        if len(digits) >= 4:
            cond |= Q(phone__contains=digits[-10:])
        qs = qs.filter(cond)
    return render(request, "panel/customers.html", {"page": Paginator(qs, 30).get_page(g.get("page")), "g": g})


@staff_required("customers.view")
def customer_detail(request, pk):
    c = get_object_or_404(Customer, pk=pk)
    u = request.user
    if request.method == "POST" and u.can("customers.manage"):
        name = request.POST.get("name", "").strip()[:80]
        status = request.POST.get("status")
        if len(name) < 2 or status not in ("ACTIVE", "VIP", "BLOCKED"):
            messages.error(request, "Enter a name and a valid status")
        else:
            c.name, c.status = name, status
            c.email = request.POST.get("email", "").strip()[:191] or None
            c.tags = ",".join(t.strip() for t in request.POST.get("tags", "").split(",") if t.strip())[:255]
            c.notes = request.POST.get("notes", "")[:2000]
            c.sms_consent = request.POST.get("sms_consent") == "on"
            c.save()
            log_activity(c, "PROFILE_UPDATED", f"Profile updated by {u.name}")
            audit(u, "customer.update", "Customer", c.pk, {"status": status, "tags": c.tags})
            messages.success(request, "Customer updated")
        return redirect(f"/panel/customers/{c.pk}/")
    return render(request, "panel/customer_detail.html", {
        "c": c, "stats": customer_stats(c), "bookings": c.bookings.order_by("-starts_at")[:50], "payments": c.payments.all()[:30],
        "refunds": Refund.objects.filter(booking__customer=c), "activities": c.activities.all()[:30], "registrations": c.registrations.select_related("event"),
        "can_manage": u.can("customers.manage"), "can_pay": u.can("payments.view"),
    })


# ───────── Payments ─────────


@staff_required("payments.view")
def payments(request):
    g = request.GET
    d_from = safe_date(g.get("from"), today() - timedelta(days=29))
    d_to = safe_date(g.get("to"), today())
    a, b = stats.span(d_from, d_to)
    qs = Payment.objects.filter(created_at__gte=a, created_at__lt=b).select_related("booking", "customer")
    if g.get("method"):
        qs = qs.filter(method=g["method"])
    if g.get("status"):
        qs = qs.filter(status=g["status"])
    if g.get("q"):
        qs = qs.filter(Q(transaction_id__icontains=g["q"]) | Q(receipt_no__icontains=g["q"]) | Q(booking__code__icontains=g["q"]))
    done = Payment.objects.filter(created_at__gte=a, created_at__lt=b, status="COMPLETED")
    by_method = [{"key": METHOD_LABEL.get(r["method"], r["method"]), "value": r["s"]} for r in done.values("method").annotate(s=Sum("amount")).order_by("-s")]
    mx = max([r["value"] for r in by_method] + [1])
    for r in by_method:
        r["pct"] = round(r["value"] * 100 / mx)
    return render(request, "panel/payments.html", {
        "page": Paginator(qs, 50).get_page(g.get("page")), "g": g, "d_from": d_from, "d_to": d_to,
        "collected": done.aggregate(s=Sum("amount"))["s"] or 0, "count": done.count(),
        "refunded": Refund.objects.filter(processed_at__gte=a, processed_at__lt=b, status="COMPLETED").aggregate(s=Sum("amount"))["s"] or 0,
        "advance": Booking.objects.filter(starts_at__gt=now()).exclude(status__in=["CANCELLED", "REJECTED"]).aggregate(s=Sum("amount_paid"))["s"] or 0,
        "pending": Payment.objects.filter(status="PENDING_VERIFICATION").select_related("booking", "customer"),
        "refunds": Refund.objects.filter(status="PENDING").select_related("booking__customer") if request.user.can("payments.refund") else [],
        "by_method": by_method, "methods": PAYMENT_METHODS, "can_record": request.user.can("payments.record"),
    })


@require_POST
@staff_required("payments.record")
def payment_verify(request, pk):
    _run(request, lambda: verify_payment(pk, request.user, request.POST.get("approve") == "1"), "Payment verified" if request.POST.get("approve") == "1" else "Payment marked as failed")
    return redirect(request.POST.get("next") or "/panel/payments/")


@require_POST
@staff_required("payments.refund")
def refund_complete(request, pk):
    _run(request, lambda: complete_refund(pk, request.user), "Refund completed")
    return redirect(request.POST.get("next") or "/panel/payments/")
