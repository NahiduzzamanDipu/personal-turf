import json
from datetime import timedelta

from django.conf import settings
from django.db.models import Count, Q
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.http import require_GET

from apps.bookings.access import authorize
from apps.bookings.engine import get_availability, load_resource
from apps.bookings.models import Booking
from apps.bookings.status import CHANGEABLE, can_transition
from apps.catalog.models import Event, Facility, Faq, GalleryItem, Game, GameCategory, GamingSetup, Offer, Package, PriceRule, Review, SpecialDate
from apps.cctv.models import TurfCamera
from apps.core.errors import AppError
from apps.core.models import SiteBranding
from apps.core.services import business, get_settings
from apps.core.timeutil import now, today
from apps.core.utils import youtube_video_id
from apps.integrations import maps

DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]


def _branding_image(field, content_type):
    asset = SiteBranding.objects.filter(pk=1).only(field).first()
    if not asset:
        raise Http404
    response = HttpResponse(bytes(getattr(asset, field)), content_type=content_type)
    response["Cache-Control"] = "public, max-age=31536000, immutable"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Disposition"] = "inline"
    return response


@require_GET
def branding_logo(request):
    asset = SiteBranding.objects.filter(pk=1).only("image_data", "content_type").first()
    if not asset or asset.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise Http404
    response = HttpResponse(bytes(asset.image_data), content_type=asset.content_type)
    response["Cache-Control"] = "public, max-age=31536000, immutable"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Disposition"] = "inline"
    return response


@require_GET
def branding_favicon(request):
    return _branding_image("favicon_data", "image/png")


def _faqs(scope=None):
    qs = Faq.objects.filter(is_active=True)
    return qs.filter(scope__in=[scope, "GENERAL"]) if scope else qs


def _upcoming_events(n=6):
    return Event.objects.filter(status__in=["OPEN", "CLOSED", "ONGOING"], ends_at__gt=now()).order_by("starts_at")[:n]


def _offers():
    t = now()
    return Offer.objects.filter(is_active=True).filter(Q(ends_at__isnull=True) | Q(ends_at__gt=t)).filter(Q(starts_at__isnull=True) | Q(starts_at__lte=t))[:4]


def _map(b):
    return {"embed": maps.embed_url(b["lat"], b["lng"], b["address"], maps.embed_key()), "directions": maps.directions_url(b["lat"], b["lng"]), "search": maps.search_url(b["lat"], b["lng"])}


def _local_business_jsonld(b, faqs):
    data = [{
        "@context": "https://schema.org", "@type": "SportsActivityLocation", "name": b["name"], "description": b["tagline"], "url": settings.APP_URL,
        "telephone": b["phone"], "email": b["email"], "priceRange": "৳৳", "currenciesAccepted": "BDT", "paymentAccepted": "Cash, bKash, Nagad, Rocket, Bank transfer",
        "address": {"@type": "PostalAddress", "streetAddress": b["address"], "addressLocality": "Dhaka", "addressCountry": "BD"},
        "geo": {"@type": "GeoCoordinates", "latitude": b["lat"], "longitude": b["lng"]},
        "sameAs": [v for v in (b.get("social") or {}).values() if v], "potentialAction": {"@type": "ReserveAction", "target": f"{settings.APP_URL}/book/"},
    }]
    if faqs:
        data.append({"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": f.question, "acceptedAnswer": {"@type": "Answer", "text": f.answer}} for f in faqs]})
    return json.dumps(data).replace("<", "\\u003c")


def home(request):
    b = business()
    turfs = list(Facility.objects.filter(is_bookable=True, is_active=True))
    setups = list(GamingSetup.objects.exclude(status="INACTIVE"))
    faqs = list(_faqs()[:6])
    d = today()
    strip = []
    for t in turfs:
        try:
            a = get_availability("TURF", t.pk, d)
            upcoming = [s for s in a["slots"] if s["status"] != "UNAVAILABLE"]
            strip.append({"turf": t, "slots": upcoming[:12], "free": sum(s["status"] == "AVAILABLE" for s in upcoming), "has": bool(upcoming)})
        except AppError:
            pass
    return render(request, "web/home.html", {
        "turfs": turfs, "setups": setups, "strip": strip, "faqs": faqs, "map": _map(b),
        "amenities": Facility.objects.filter(is_bookable=False, is_active=True)[:6], "events": _upcoming_events(3), "offers": _offers(),
        "gallery": GalleryItem.objects.filter(is_active=True)[:6], "reviews": Review.objects.filter(is_published=True)[:3],
        "packages": Package.objects.filter(is_active=True)[:3], "min_turf": min((t.hourly_price for t in turfs), default=None),
        "min_game": min((s.hourly_price for s in setups), default=None), "jsonld": _local_business_jsonld(b, faqs),
    })


def _checkout_config(request):
    s = get_settings(["booking.allowedMethods", "payments.manualInstructions"])
    u = request.user
    me = None
    if u.is_authenticated and not u.is_staff_member:
        me = {"name": u.name, "phone": u.phone or "", "email": u.email or ""}
    return {"methods": s["booking.allowedMethods"], "instructions": s["payments.manualInstructions"], "me": me}


def turf_resources():
    return [{"id": str(t.pk), "slug": t.slug, "name": t.name, "subtitle": " · ".join(x for x in [t.dimensions, " · ".join(t.sports)] if x), "image": t.first_image, "pricePerHour": t.hourly_price}
            for t in Facility.objects.filter(is_bookable=True, is_active=True)]


def gaming_resources():
    setups = GamingSetup.objects.exclude(status="INACTIVE").prefetch_related("games")
    games = Game.objects.filter(is_active=True, category__is_active=True)
    cats = GameCategory.objects.filter(is_active=True)
    gl = [{"id": str(g.pk), "slug": g.slug, "name": g.name, "categoryId": str(g.category_id), "platform": g.platform, "minPlayers": g.min_players, "maxPlayers": g.max_players, "coverUrl": g.cover_url, "hourlyRate": g.hourly_rate} for g in games]
    used = {g["categoryId"] for g in gl}
    return {
        "resources": [{"id": str(s.pk), "name": s.name, "subtitle": " · ".join(x for x in [s.display, f"{s.controllers} controller{'s' if s.controllers != 1 else ''}", "Under maintenance" if s.status == "MAINTENANCE" else ""] if x),
                       "image": s.first_image, "pricePerHour": s.hourly_price, "gameIds": [str(g.pk) for g in s.games.all()]} for s in setups],
        "games": gl,
        "categories": [{"id": str(c.pk), "name": c.name} for c in cats if str(c.pk) in used],
    }


def book(request):
    resources = turf_resources()
    initial = next((r["id"] for r in resources if r["slug"] == request.GET.get("turf")), resources[0]["id"] if resources else None)
    cfg = {"type": "TURF", "resources": resources, "initialResourceId": initial, **_checkout_config(request), "days": 14}
    video_url = get_settings(["booking.youtubeVideoUrl"])["booking.youtubeVideoUrl"]
    return render(request, "web/book.html", {"flow": cfg, "has_resources": bool(resources), "youtube_video_id": youtube_video_id(video_url)})


def gaming(request):
    data = gaming_resources()
    g = request.GET.get("game")
    initial = next((x["id"] for x in data["games"] if g and (x["id"] == g or x["slug"] == g)), None)
    cfg = {"type": "GAMING", **data, "initialGameId": initial, **_checkout_config(request), "days": 14}
    return render(request, "web/gaming.html", {
        "flow": cfg, "has_resources": bool(data["games"] and data["resources"]),
        "setups": GamingSetup.objects.exclude(status="INACTIVE").prefetch_related("games"), "faqs": _faqs("GAMING"),
        "packages": Package.objects.filter(is_active=True, type__in=["GAMING", "BUNDLE"]),
    })


def facilities(request):
    allf = Facility.objects.filter(is_active=True)
    return render(request, "web/facilities.html", {"bookable": allf.filter(is_bookable=True), "amenities": allf.filter(is_bookable=False)})


def about(request):
    turfs = Facility.objects.filter(is_bookable=True, is_active=True)
    sports = sorted({s for t in turfs for s in t.sports})
    return render(request, "web/about.html", {"turf_count": turfs.count(), "setup_count": GamingSetup.objects.exclude(status="INACTIVE").count(), "sports": sports, "gallery": GalleryItem.objects.filter(is_active=True)[:4]})


def gallery(request):
    items = list(GalleryItem.objects.filter(is_active=True))
    cats = sorted({i.category for i in items})
    return render(request, "web/gallery.html", {"items": items, "cats": cats, "items_json": [{"title": i.title, "category": i.category, "type": i.media_type, "url": i.url, "alt": i.alt or i.title} for i in items]})


def pricing(request):
    turfs = list(Facility.objects.filter(is_bookable=True, is_active=True))
    rules = list(PriceRule.objects.filter(is_active=True))

    def days(s):
        d = [int(x) for x in s.split(",") if x != ""]
        return "Every day" if len(d) == 7 else ", ".join(DAYS[x] for x in d)

    for t in turfs:
        t.rules = [(r, days(r.days_of_week)) for r in rules if r.resource_type == "TURF" and r.resource_id in ("", str(t.pk))]
    return render(request, "web/pricing.html", {
        "turfs": turfs, "setups": GamingSetup.objects.exclude(status="INACTIVE"), "packages": Package.objects.filter(is_active=True),
        "games": Game.objects.filter(is_active=True, hourly_rate__isnull=False), "holidays": SpecialDate.objects.filter(type="HOLIDAY", date__gte=today())[:6],
    })


def contact(request):
    return render(request, "web/contact.html", {"map": _map(business())})


def events(request):
    evs = Event.objects.exclude(status="DRAFT").filter(ends_at__gt=now() - timedelta(days=30)).order_by("starts_at").annotate(n=Count("registrations", filter=~Q(registrations__status="CANCELLED")))
    return render(request, "web/events.html", {"events": evs, "now": now()})


def event_detail(request, slug):
    e = get_object_or_404(Event.objects.exclude(status="DRAFT"), slug=slug)
    n = e.registrations.exclude(status="CANCELLED").count()
    full = e.participant_limit is not None and n >= e.participant_limit
    closed = not e.registration_open or e.status != "OPEN" or (e.registration_deadline and e.registration_deadline < now()) or full
    u = request.user
    me = {"name": u.name, "phone": u.phone or ""} if u.is_authenticated and not u.is_staff_member else None
    return render(request, "web/event_detail.html", {"e": e, "n": n, "full": full, "closed": closed, "me": me})


def lookup(request):
    return render(request, "web/lookup.html", {"code": request.GET.get("code", "")})


def booking_detail(request, pk):
    access = request.GET.get("access")
    try:
        kind, b = authorize(request, pk, access)
    except AppError:
        raise Http404
    try:
        hours = load_resource(b.type, b.resource_id).cancel_hours_before
    except AppError:
        hours = 12
    deadline = b.starts_at - timedelta(hours=hours)
    before = now() < deadline
    s = get_settings(["cctv.maxRequestAgeDays", "cctv.retentionDays"])
    cams = list(TurfCamera.objects.filter(facility_id=b.resource_id, channel__is_enabled=True).select_related("channel")) if b.type == "TURF" else []
    ended = b.ends_at < now()
    age_ok = (now() - b.ends_at).days <= min(s["cctv.maxRequestAgeDays"], s["cctv.retentionDays"])
    actions = {
        "can_cancel": before and can_transition(b.status, "CANCELLED"),
        "can_reschedule": before and b.status in CHANGEABLE,
        "can_footage": b.type == "TURF" and ended and age_ok and b.status in ("COMPLETED", "CHECKED_IN", "IN_PROGRESS") and bool(cams),
        "deadline": deadline,
    }
    return render(request, "web/booking_detail.html", {
        "b": b, "items": b.items.all(), "access": access or "", "actions": actions, "cameras": [{"id": c.channel_id, "name": c.channel.name} for c in cams],
        "footage": b.footage_requests.prefetch_related("files"), "map": _map(business()),
        "reschedule_cfg": {"type": b.type, "resourceId": b.resource_id, "slotCount": b.items.count(), "bookingId": b.pk, "access": access or ""},
    })


def account(request):
    u = request.user
    if not u.is_authenticated:
        return redirect("/login/?next=/account/")
    if u.is_staff_member:
        return redirect("/panel/")
    cust = getattr(u, "customer", None)
    rows = list(Booking.objects.filter(customer=cust).order_by("-starts_at")[:100]) if cust else []
    t = now()
    upcoming = [b for b in reversed(rows) if b.ends_at >= t and b.status not in ("CANCELLED", "REJECTED")]
    past = [b for b in rows if b not in upcoming]
    return render(request, "web/account.html", {"upcoming": upcoming, "past": past})


def developers(request):
    return render(request, "web/developers.html")


def robots_txt(request):
    lines = ["User-agent: *", "Allow: /", "Disallow: /panel/", "Disallow: /api/", "Disallow: /account/", "Disallow: /booking/", f"Sitemap: {settings.APP_URL}/sitemap.xml"]
    return HttpResponse("\n".join(lines) + "\n", content_type="text/plain")


def not_found(request, exception=None):
    return render(request, "web/404.html", status=404)
