from collections import Counter, defaultdict
from datetime import date, timedelta

from django.db.models import Q, Sum

from apps.bookings.models import Booking, Payment, Refund
from apps.catalog.models import Facility, GamingSetup
from apps.cctv.models import FootageRequest
from apps.core.timeutil import local_date_of, local_minute_of, local_to_utc, now, today
from apps.integrations.models import Integration
from apps.notifications.models import NotificationLog

LIVE = ~Q(status__in=["CANCELLED", "REJECTED"])


def span(d_from: date, d_to: date):
    return local_to_utc(d_from, 0), local_to_utc(d_to + timedelta(days=1), 0)


def revenue(a, b, type_=None):
    p = Payment.objects.filter(status="COMPLETED", created_at__gte=a, created_at__lt=b)
    r = Refund.objects.filter(status="COMPLETED", processed_at__gte=a, processed_at__lt=b)
    if type_:
        p, r = p.filter(booking__type=type_), r.filter(booking__type=type_)
    return (p.aggregate(s=Sum("amount"))["s"] or 0) - (r.aggregate(s=Sum("amount"))["s"] or 0)


def dashboard():
    t = today()
    t0, t1 = span(t, t)
    n = now()
    todays = Booking.objects.filter(LIVE, local_date=t)
    active = list(Booking.objects.filter(starts_at__lte=n, ends_at__gt=n, status__in=["CONFIRMED", "RESERVED", "CHECKED_IN", "IN_PROGRESS"]).select_related("customer"))
    occupied = {b.resource_id for b in active if b.type == "TURF"}
    busy = {b.resource_id for b in active if b.type == "GAMING"}
    pend = Booking.objects.filter(status__in=["PENDING", "AWAITING_PAYMENT", "CONFIRMED", "RESERVED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"], payment_status__in=["UNPAID", "PARTIAL"], ends_at__gt=n - timedelta(days=30))
    agg = pend.aggregate(t=Sum("total"), p=Sum("amount_paid"))
    week0 = local_to_utc(t - timedelta(days=6), 0)
    return {
        "today_count": todays.count(), "today_turf": todays.filter(type="TURF").count(), "today_gaming": todays.filter(type="GAMING").count(),
        "rev_today": revenue(t0, t1), "rev_week": revenue(week0, t1), "rev_month": revenue(local_to_utc(t.replace(day=1), 0), t1),
        "upcoming": Booking.objects.filter(starts_at__gt=n, starts_at__lt=n + timedelta(hours=6), status__in=["PENDING", "AWAITING_PAYMENT", "CONFIRMED", "RESERVED"]).select_related("customer").order_by("starts_at")[:8],
        "turfs": [{"name": f.name, "occupied": str(f.pk) in occupied} for f in Facility.objects.filter(is_bookable=True, is_active=True)],
        "setups": [{"name": s.name, "status": s.status, "in_use": str(s.pk) in busy} for s in GamingSetup.objects.exclude(status="INACTIVE")],
        "pending_count": pend.count(), "pending_due": (agg["t"] or 0) - (agg["p"] or 0),
        "to_verify": Payment.objects.filter(status="PENDING_VERIFICATION").count(),
        "footage": FootageRequest.objects.filter(status__in=["REQUESTED", "PENDING_REVIEW", "FAILED"]).count(),
        "sms_sent": NotificationLog.objects.filter(channel="SMS", status="SENT", created_at__gte=week0).count(),
        "sms_failed": NotificationLog.objects.filter(channel="SMS", status="FAILED", created_at__gte=week0).count(),
        "integrations": Integration.objects.all(),
    }


def daily(d_from, d_to, type_=None):
    a, b = span(d_from, d_to)
    days = [d_from + timedelta(days=i) for i in range((d_to - d_from).days + 1)]
    out = {d: {"date": d, "revenue": 0, "bookings": 0, "turf": 0, "gaming": 0} for d in days}
    pay = Payment.objects.filter(status="COMPLETED", created_at__gte=a, created_at__lt=b)
    ref = Refund.objects.filter(status="COMPLETED", processed_at__gte=a, processed_at__lt=b)
    bk = Booking.objects.filter(LIVE, starts_at__gte=a, starts_at__lt=b)
    if type_:
        pay, ref, bk = pay.filter(booking__type=type_), ref.filter(booking__type=type_), bk.filter(type=type_)
    for p in pay.values("amount", "created_at"):
        e = out.get(local_date_of(p["created_at"]))
        if e:
            e["revenue"] += p["amount"]
    for r in ref.values("amount", "processed_at"):
        e = out.get(local_date_of(r["processed_at"]))
        if e:
            e["revenue"] -= r["amount"]
    for x in bk.values("starts_at", "type"):
        e = out.get(local_date_of(x["starts_at"]))
        if e:
            e["bookings"] += 1
            e["turf" if x["type"] == "TURF" else "gaming"] += 1
    return list(out.values())


def ranked(counter, money=False):
    return [{"key": k, "value": v} for k, v in sorted(counter.items(), key=lambda kv: -kv[1])][:8]


def report(d_from, d_to, type_=None, resource_id=None):
    a, b = span(d_from, d_to)
    qs = Booking.objects.filter(starts_at__gte=a, starts_at__lt=b)
    if type_:
        qs = qs.filter(type=type_)
    if resource_id:
        qs = qs.filter(resource_id=resource_id)
    rows = list(qs.values("type", "status", "resource_id", "resource_name", "game_name", "total", "amount_paid", "amount_refunded", "discount", "duration_minutes", "starts_at", "source", "customer_id", "created_by__name"))
    live = [r for r in rows if r["status"] not in ("CANCELLED", "REJECTED")]
    pays = Payment.objects.filter(status="COMPLETED", created_at__gte=a, created_at__lt=b)
    if type_:
        pays = pays.filter(booking__type=type_)
    pays = list(pays.values("amount", "method", "recorded_by__name"))
    refunds = list(Refund.objects.filter(created_at__gte=a, created_at__lt=b).values("amount", "status"))
    by_res, n_res, by_game, by_src, by_status, by_method, by_staff, staff_bk = (defaultdict(int) for _ in range(8))
    peak = Counter()
    cust = Counter()
    for r in live:
        by_res[r["resource_name"]] += r["total"]
        n_res[r["resource_name"]] += 1
        if r["game_name"]:
            by_game[r["game_name"]] += 1
        by_src[r["source"]] += 1
        peak[local_minute_of(r["starts_at"]) // 60] += 1
        cust[r["customer_id"]] += 1
    for r in rows:
        by_status[r["status"]] += 1
        if r["created_by__name"]:
            staff_bk[r["created_by__name"]] += 1
    for p in pays:
        by_method[p["method"]] += p["amount"]
        if p["recorded_by__name"]:
            by_staff[p["recorded_by__name"]] += p["amount"]
    ndays = (d_to - d_from).days + 1
    util = []
    for f in Facility.objects.filter(is_bookable=True):
        close = f.close_minute + 1440 if f.close_minute <= f.open_minute else f.close_minute
        cap = (close - f.open_minute) * ndays
        used = sum(r["duration_minutes"] for r in live if r["resource_id"] == str(f.pk))
        util.append({"name": f.name, "used_h": round(used / 60), "pct": round(used * 100 / cap) if cap else 0})
    fp = FootageRequest.objects.filter(created_at__gte=a, created_at__lt=b).values_list("status", flat=True)
    sms = NotificationLog.objects.filter(channel="SMS", created_at__gte=a, created_at__lt=b).values_list("status", flat=True)
    max_peak = max(peak.values() or [1])
    return {
        "summary": {
            "bookings": len(live), "cancelled": sum(r["status"] == "CANCELLED" for r in rows), "no_show": sum(r["status"] == "NO_SHOW" for r in rows),
            "gross": sum(r["total"] for r in live), "discounts": sum(r["discount"] for r in live), "collected": sum(p["amount"] for p in pays),
            "refunded": sum(r["amount"] for r in refunds if r["status"] == "COMPLETED"), "refunds_pending": sum(r["amount"] for r in refunds if r["status"] == "PENDING"),
            "outstanding": sum(max(0, r["total"] - r["amount_paid"] + r["amount_refunded"]) for r in live), "customers": len(cust), "repeat": sum(1 for v in cust.values() if v > 1),
        },
        "series": daily(d_from, d_to, type_),
        "by_resource": ranked(by_res), "bookings_by_resource": ranked(n_res), "by_game": ranked(by_game), "by_source": ranked(by_src),
        "by_status": ranked(by_status), "by_method": ranked(by_method), "by_staff": ranked(by_staff), "staff_bookings": ranked(staff_bk),
        "peak": [{"hour": h, "n": peak.get(h, 0), "alpha": round(0.06 + peak.get(h, 0) / max_peak * 0.85, 2)} for h in list(range(6, 24)) + [0, 1, 2]],
        "util": util, "footage": ranked(Counter(fp)), "sms": ranked(Counter(sms)),
    }


def chart(series, key, money=False):
    """Pre-computes bar heights (0–100) for the CSS bar chart."""
    mx = max([abs(s[key]) for s in series] + [1])
    step = max(1, len(series) // 10)
    return [{**s, "h": round(abs(s[key]) * 100 / mx, 1), "v": s[key], "show": i % step == 0} for i, s in enumerate(series)]


def default_range(days=30):
    t = today()
    return t - timedelta(days=days - 1), t
