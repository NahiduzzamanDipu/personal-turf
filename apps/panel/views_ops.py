import csv
import json
import secrets
import uuid
from datetime import timedelta

from django.contrib import messages
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.paginator import Paginator
from django.db import IntegrityError, transaction
from django.db.models import Count
from django.http import HttpResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.http import require_POST

from apps.accounts.decorators import staff_required
from apps.accounts.models import AccessPermission, ApiKey, LoginHistory, Role, User
from apps.accounts.permissions import PERMISSIONS
from apps.bookings.models import Booking, Customer, Payment
from apps.catalog.models import EventRegistration, Facility
from apps.cctv.models import CctvChannel, FootageRequest, NvrDevice, TurfCamera
from apps.cctv.services import attach_manual, review, save_nvr, test_nvr
from apps.core.branding import branding_urls, process_logo_upload
from apps.core.errors import AppError
from apps.core.models import AuditLog, SiteBranding
from apps.core.services import DEFAULTS, audit, get_settings, rate_limit, set_setting
from apps.core.timeutil import fmt_date, fmt_time, today
from apps.core.utils import csv_safe, normalize_bd_phone, sha256, youtube_video_id
from apps.integrations import registry
from apps.integrations.maps import embed_key, embed_url
from apps.integrations.models import ApiLog
from apps.integrations.sms import get_sms_provider
from apps.notifications.models import InAppNotification, NotificationLog
from apps.notifications.queue import enqueue
from apps.notifications.services import queue_message

from . import stats


# ───────── CCTV ─────────


@staff_required("cctv.requests", "cctv.devices")
def cctv(request):
    u = request.user
    if request.method == "POST":
        a = request.POST.get("action")
        try:
            if a in ("approve", "reject", "retry", "upload") and u.can("cctv.requests"):
                fr = get_object_or_404(FootageRequest, pk=request.POST.get("request"))
                if a == "retry":
                    fr.status, fr.mode = "APPROVED", "AUTOMATIC"
                    fr.save()
                    enqueue("footage.process", {"requestId": fr.pk}, unique_key=f"footage:{fr.pk}:{uuid.uuid4().hex[:8]}", max_attempts=3)
                    audit(u, "footage.retry", "FootageRequest", fr.pk)
                    messages.success(request, "Automatic export queued again")
                elif a == "upload":
                    f = request.FILES.get("file")
                    if not f:
                        raise AppError("BAD_REQUEST", "Choose a video file")
                    attach_manual(fr.pk, u, f)
                    messages.success(request, "Clip uploaded — customer notified")
                else:
                    review(fr.pk, u, a == "approve", request.POST.get("reason", ""))
                    messages.success(request, "Approved — export queued" if a == "approve" else "Request rejected")
            elif a == "nvr_save" and u.can("cctv.devices"):
                nvr = get_object_or_404(NvrDevice, pk=request.POST["nvr"]) if request.POST.get("nvr") else None
                port = request.POST.get("port", "80")
                if not port.isdigit() or not request.POST.get("name") or not request.POST.get("username"):
                    raise AppError("BAD_REQUEST", "Name, host, port and username are required")
                save_nvr(u, {k: request.POST.get(k, "") for k in ("name", "host", "port", "protocol", "username", "password", "time_mode")}, nvr)
                messages.success(request, "NVR saved. Run Test connection to detect capabilities.")
            elif a == "nvr_test" and u.can("cctv.devices"):
                ok, msg = test_nvr(u, get_object_or_404(NvrDevice, pk=request.POST["nvr"]))
                (messages.success if ok else messages.error)(request, msg)
            elif a == "nvr_delete" and u.can("cctv.devices"):
                n = get_object_or_404(NvrDevice, pk=request.POST["nvr"])
                audit(u, "nvr.delete", "NvrDevice", n.pk)
                n.delete()
                messages.success(request, "NVR removed")
            elif a == "channel" and u.can("cctv.devices"):
                ch = get_object_or_404(CctvChannel, pk=request.POST["channel"])
                ch.is_enabled = request.POST.get("enabled") == "1"
                ch.save(update_fields=["is_enabled"])
            elif a == "mapping" and u.can("cctv.devices"):
                fac = get_object_or_404(Facility, pk=request.POST["facility"])
                ids = [int(x) for x in request.POST.getlist("channels") if x.isdigit()]
                primary = request.POST.get("primary")
                with transaction.atomic():
                    TurfCamera.objects.filter(facility=fac).delete()
                    for cid in ids:
                        TurfCamera.objects.create(facility=fac, channel_id=cid, is_primary=str(cid) == primary or (not primary and cid == ids[0]))
                audit(u, "cctv.mapping", "Facility", fac.pk, {"channels": ids})
                messages.success(request, f"Cameras for {fac.name} saved")
        except AppError as e:
            messages.error(request, e.message)
        return redirect(f"/panel/cctv/?tab={request.POST.get('tab', 'requests')}")
    s = get_settings(["cctv.requireApproval", "cctv.bufferBeforeMinutes", "cctv.bufferAfterMinutes", "cctv.linkTtlHours", "cctv.retentionDays"])
    nvrs = list(NvrDevice.objects.prefetch_related("channels__turfs", "logs")) if u.can("cctv.devices") else []
    channels = [c for n in nvrs for c in n.channels.all()]
    turfs = list(Facility.objects.filter(is_bookable=True))
    for t in turfs:
        t.mapped = {m.channel_id: m.is_primary for m in TurfCamera.objects.filter(facility=t)}
    return render(request, "panel/cctv.html", {
        "tab": request.GET.get("tab", "requests" if u.can("cctv.requests") else "devices"), "s": s,
        "requests": FootageRequest.objects.select_related("booking", "customer").annotate(nfiles=Count("files"))[:100] if u.can("cctv.requests") else [],
        "nvrs": nvrs, "channels": channels, "turfs": turfs, "can_devices": u.can("cctv.devices"), "can_requests": u.can("cctv.requests"),
    })


# ───────── SMS ─────────


@staff_required("sms.manage")
def sms(request):
    if request.method == "POST":
        try:
            rate_limit(f"smstest:{request.user.pk}", 10, 3600)
            phone = normalize_bd_phone(request.POST.get("phone"))
            msg = request.POST.get("message", "").strip()[:480]
            p = get_sms_provider()
            if not phone or not msg:
                raise AppError("BAD_REQUEST", "Enter a valid mobile number and a message")
            if not p:
                raise AppError("BAD_REQUEST", "SMS provider is not configured. Set up BulkSMSBD under API & Integrations.")
            r = p.send(phone, msg)
            NotificationLog.objects.create(event="admin.test", channel="SMS", recipient=phone, body=msg, status="SENT" if r.ok else "FAILED", provider=p.name,
                                           provider_ref=r.message_id or "", error="" if r.ok else r.error[:500], attempts=1, idempotency_key=f"test:{uuid.uuid4().hex}")
            audit(request.user, "sms.test", "Integration", "sms.bulksmsbd", {"ok": r.ok})
            (messages.success if r.ok else messages.error)(request, "Accepted by provider" if r.ok else r.error)
        except AppError as e:
            messages.error(request, e.message)
        return redirect("/panel/sms/")
    p = get_sms_provider()
    bal = p.balance() if p else None
    since = stats.span(today() - timedelta(days=29), today())[0]
    counts = dict(NotificationLog.objects.filter(channel="SMS", created_at__gte=since).values_list("status").annotate(n=Count("id")))
    qs = NotificationLog.objects.filter(channel="SMS")
    if request.GET.get("status"):
        qs = qs.filter(status=request.GET["status"])
    return render(request, "panel/sms.html", {"provider": p, "balance": bal, "counts": counts, "logs": qs[:100], "status": request.GET.get("status", "")})


@require_POST
@staff_required("sms.manage", "notifications.send")
def notification_retry(request, pk):
    log = get_object_or_404(NotificationLog, pk=pk)
    if log.status == "SENT":
        messages.error(request, "Already sent")
    elif log.attempts >= 8:
        messages.error(request, "Retry limit reached for this message")
    else:
        log.status, log.error = "QUEUED", ""
        log.save(update_fields=["status", "error"])
        enqueue("notification.send", {"logId": log.pk}, unique_key=f"notif:{log.pk}:retry:{log.attempts}", max_attempts=2)
        audit(request.user, "notification.retry", "NotificationLog", log.pk)
        messages.success(request, "Re-queued")
    return redirect(request.POST.get("next") or "/panel/sms/")


# ───────── Integrations ─────────


@staff_required("integrations.manage")
def integrations(request):
    u = request.user
    registry.ensure_rows()
    if request.method == "POST":
        a = request.POST.get("action")
        key = request.POST.get("key", "")
        try:
            if a == "save" and key in registry.DEFS:
                d = registry.DEFS[key]
                for c in d["config"]:
                    v = request.POST.get(f"cfg_{c[0]}", "").strip()
                    if c[0].lower().endswith("url") and v and not v.startswith(("http://", "https://")):
                        raise AppError("BAD_REQUEST", f"{c[1]} must be a full URL")
                registry.save(key, enabled=request.POST.get("enabled") == "on", environment=request.POST.get("environment"), timeout_ms=request.POST.get("timeout_ms") or None,
                              config={c[0]: request.POST.get(f"cfg_{c[0]}", "").strip() for c in d["config"]}, secrets={s[0]: request.POST.get(f"sec_{s[0]}", "") for s in d["secrets"]})
                audit(u, "integration.update", "Integration", key, {"enabled": request.POST.get("enabled") == "on", "secrets_changed": [s[0] for s in d["secrets"] if request.POST.get(f"sec_{s[0]}")]})
                messages.success(request, "Integration saved")
            elif a == "test" and key in registry.DEFS:
                ok, msg = _test_integration(key)
                audit(u, "integration.test", "Integration", key, {"ok": ok, "message": msg})
                (messages.success if ok else messages.error)(request, msg)
            elif a == "key_create":
                scopes = [s for s in request.POST.getlist("scopes") if s in PERMISSIONS]
                name = request.POST.get("name", "").strip()[:60]
                if len(name) < 2 or not scopes:
                    raise AppError("BAD_REQUEST", "Give the key a name and at least one scope")
                if not u.is_super and any(not u.can(s) for s in scopes):
                    raise AppError("FORBIDDEN", "You can only grant scopes you hold yourself")
                prefix = secrets.token_hex(4)
                raw = f"tzk_{prefix}_{secrets.token_urlsafe(24)}"
                k = ApiKey.objects.create(name=name, prefix=prefix, key_hash=sha256(raw), scopes=scopes, created_by=u)
                audit(u, "apikey.create", "ApiKey", k.pk, {"name": name, "scopes": scopes})
                request.session["new_api_key"] = raw
                messages.success(request, "API key created — copy it now, it won't be shown again.")
            elif a == "key_revoke":
                from apps.core.timeutil import now

                ApiKey.objects.filter(pk=request.POST.get("id")).update(revoked_at=now())
                audit(u, "apikey.revoke", "ApiKey", request.POST.get("id"))
                messages.success(request, "Key revoked")
        except AppError as e:
            messages.error(request, e.message)
        return redirect(f"/panel/integrations/?tab={request.POST.get('tab', 'integrations')}")
    logs = ApiLog.objects.all()
    if request.GET.get("provider"):
        logs = logs.filter(provider=request.GET["provider"])
    if request.GET.get("failed"):
        logs = logs.filter(success=False)
    return render(request, "panel/integrations.html", {
        "tab": request.GET.get("tab", "integrations"), "items": registry.public_view(), "logs": logs[:100], "providers": list(registry.DEFS),
        "keys": ApiKey.objects.select_related("created_by"), "new_key": request.session.pop("new_api_key", None),
        "scopes": [(k, v[1]) for k, v in PERMISSIONS.items()], "g": request.GET,
    })


def _test_integration(key):
    if key == "sms.bulksmsbd":
        p = get_sms_provider()
        return p.health_check() if p else (False, "Enable the integration and fill in the send URL, sender ID and API key first.")
    if key == "maps.google":
        k = embed_key()
        if not k:
            return True, "No embed key set — the keyless embed and directions links are in use."
        from apps.integrations.http import logged_request

        r = logged_request(key, "embed-check", "GET", embed_url(address="Dhaka", api_key=k))
        return (True, "Maps Embed API key accepted.") if r.ok else (False, r.error or "Embed request failed")
    if key in ("payment.manual", "webhooks"):
        return True, "Internal integration — always available."
    if key == "email.smtp":
        from apps.integrations.email import get_email_provider

        p = get_email_provider()
        if not p:
            return False, "Enable SMTP and set host and from address first."
        try:
            p.backend.open()
            p.backend.close()
            return True, "SMTP login succeeded."
        except Exception as e:  # noqa: BLE001
            return False, f"SMTP error: {e}"
    return False, "No automated test is available for this integration."


# ───────── Reports ─────────


@staff_required("reports.view")
def reports(request):
    from apps.core.timeutil import safe_date

    d0, d1 = stats.default_range(30)
    d_from, d_to = safe_date(request.GET.get("from"), d0), safe_date(request.GET.get("to"), d1)
    t = request.GET.get("type") if request.GET.get("type") in ("TURF", "GAMING") else None
    rep = stats.report(d_from, d_to, t, request.GET.get("resource") or None)
    fin = request.user.can("reports.financial")
    from apps.catalog.models import GamingSetup

    return render(request, "panel/reports.html", {
        "r": rep, "fin": fin, "bars": stats.chart(rep["series"], "revenue" if fin else "bookings"), "d_from": d_from, "d_to": d_to, "g": request.GET,
        "resources": [(str(f.pk), f.name) for f in Facility.objects.filter(is_bookable=True)] + [(str(s.pk), s.name) for s in GamingSetup.objects.all()],
    })


@staff_required("reports.view")
def reports_export(request):
    from apps.core.timeutil import safe_date

    d0, d1 = stats.default_range(30)
    d_from, d_to = safe_date(request.GET.get("from"), d0), safe_date(request.GET.get("to"), d1)
    a, b = stats.span(d_from, d_to)
    kind = "payments" if request.GET.get("kind") == "payments" else "bookings"
    resp = HttpResponse(content_type="text/csv; charset=utf-8")
    resp["Content-Disposition"] = f'attachment; filename="{kind}-{d_from}-to-{d_to}.csv"'
    resp.write("﻿")
    w = csv.writer(resp)
    if kind == "payments":
        if not request.user.can("reports.financial"):
            return HttpResponse(status=404)
        w.writerow(["Receipt", "Date", "Time", "Booking", "Type", "Resource", "Customer", "Phone", "Method", "Amount", "Status", "TrxID"])
        for p in Payment.objects.filter(created_at__gte=a, created_at__lt=b).select_related("booking", "customer"):
            w.writerow([csv_safe(x) for x in [p.receipt_no, fmt_date(p.created_at), fmt_time(p.created_at), getattr(p.booking, "code", ""), getattr(p.booking, "type", ""), getattr(p.booking, "resource_name", ""), getattr(p.customer, "name", ""), getattr(p.customer, "phone", ""), p.method, p.amount, p.status, p.transaction_id]])
    else:
        w.writerow(["Booking", "Type", "Resource", "Game", "Date", "Start", "End", "Customer", "Phone", "Status", "Total", "Paid", "Refunded", "Source"])
        for x in Booking.objects.filter(starts_at__gte=a, starts_at__lt=b).select_related("customer"):
            w.writerow([csv_safe(v) for v in [x.code, x.type, x.resource_name, x.game_name, fmt_date(x.starts_at), fmt_time(x.starts_at), fmt_time(x.ends_at), x.customer.name, x.customer.phone, x.status, x.total, x.amount_paid, x.amount_refunded, x.source]])
    audit(request.user, "report.export", "Report", kind, {"from": str(d_from), "to": str(d_to)})
    return resp


# ───────── Staff & roles ─────────


def _guard_role(actor, role_key):
    if role_key == "customer":
        raise AppError("BAD_REQUEST", "Pick a staff role")
    if role_key == "super_admin" and not actor.is_super:
        raise AppError("FORBIDDEN", "Only a super admin can assign the Super Admin role")


@staff_required("staff.manage")
def staff(request):
    u = request.user
    if request.method == "POST":
        a = request.POST.get("action")
        try:
            if a == "create":
                role_key = request.POST.get("role")
                _guard_role(u, role_key)
                email = request.POST.get("email", "").strip().lower()
                pw = request.POST.get("password", "")
                name = request.POST.get("name", "").strip()
                if len(name) < 2 or "@" not in email:
                    raise AppError("BAD_REQUEST", "Enter a name and a valid email")
                try:
                    validate_password(pw)
                except ValidationError as e:
                    raise AppError("BAD_REQUEST", " ".join(e.messages))
                phone = normalize_bd_phone(request.POST.get("phone")) if request.POST.get("phone") else None
                try:
                    nu = User.objects.create_user(email=email, phone=phone, password=pw, role_key=role_key, name=name)
                except IntegrityError:
                    raise AppError("CONFLICT", "A user with this email or phone already exists")
                audit(u, "staff.create", "User", nu.pk, {"email": email, "role": role_key})
                messages.success(request, f"{name} added")
            elif a == "update":
                target = get_object_or_404(User.objects.select_related("role"), pk=request.POST.get("user"))
                if target.role.key == "customer":
                    raise AppError("BAD_REQUEST", "Not a staff account")
                if target.is_super and not u.is_super:
                    raise AppError("FORBIDDEN", "Only a super admin can edit a super admin")
                role_key = request.POST.get("role", target.role.key)
                role_changed = role_key != target.role.key
                active = request.POST.get("is_active") == "on"
                if target.pk == u.pk and (not active or role_key != target.role.key):
                    raise AppError("BAD_REQUEST", "You cannot deactivate or change the role of your own account")
                if role_key != target.role.key:
                    _guard_role(u, role_key)
                    target.role = Role.objects.get(key=role_key)
                pw = request.POST.get("password", "")
                if pw:
                    try:
                        validate_password(pw, target)
                    except ValidationError as e:
                        raise AppError("BAD_REQUEST", " ".join(e.messages))
                    target.set_password(pw)
                    target.failed_logins, target.locked_until = 0, None
                changed_access = role_changed or bool(pw) or target.is_active != active
                target.is_active = active
                target.name = request.POST.get("name", target.name).strip()[:80] or target.name
                target.save()
                if changed_access or not active:
                    _end_sessions(target.pk)
                audit(u, "staff.update", "User", target.pk, {"role": role_key, "active": active, "password_changed": bool(pw)})
                messages.success(request, "Staff updated")
            elif a == "perms":
                role = get_object_or_404(Role, pk=request.POST.get("role"))
                if role.key in ("super_admin", "customer"):
                    raise AppError("BAD_REQUEST", "This role's permissions are fixed")
                if role.key == "admin" and not u.is_super:
                    raise AppError("FORBIDDEN", "Only a super admin can change the Admin role")
                keys = [k for k in request.POST.getlist("perms") if k in PERMISSIONS]
                if not u.is_super and any(not u.can(k) for k in keys):
                    raise AppError("FORBIDDEN", "You can only grant permissions you hold yourself")
                role.permissions.set(AccessPermission.objects.filter(key__in=keys))
                audit(u, "role.permissions", "Role", role.pk, {"role": role.key, "permissions": keys})
                messages.success(request, f"{role.name} permissions saved")
        except AppError as e:
            messages.error(request, e.message)
        return redirect(f"/panel/staff/?tab={request.POST.get('tab', 'staff')}")
    roles = list(Role.objects.prefetch_related("permissions"))
    perms = list(AccessPermission.objects.all())
    for r in roles:
        r.keys = {p.key for p in r.permissions.all()}
        r.editable = r.key not in ("super_admin", "customer") and (u.is_super or r.key != "admin")
    groups = {}
    for p in perms:
        groups.setdefault(p.group, []).append(p)
    from django.contrib.sessions.models import Session
    from django.utils import timezone

    return render(request, "panel/staff.html", {
        "tab": request.GET.get("tab", "staff"), "staff": User.objects.exclude(role__key="customer").select_related("role").order_by("created_at"),
        "roles": [r for r in roles if r.key != "customer"], "assignable": [r for r in roles if r.key != "customer" and (u.is_super or r.key != "super_admin")],
        "groups": groups, "logins": LoginHistory.objects.select_related("user").exclude(user__role__key="customer")[:60],
        "sessions": Session.objects.filter(expire_date__gt=timezone.now()).count(),
    })


def _end_sessions(user_id):
    from django.contrib.sessions.models import Session
    from django.utils import timezone

    for s in Session.objects.filter(expire_date__gt=timezone.now()):
        if str(s.get_decoded().get("_auth_user_id")) == str(user_id):
            s.delete()


# ───────── Notifications ─────────


@staff_required("notifications.send", "sms.manage")
def notifications(request):
    u = request.user
    if request.method == "POST":
        a = request.POST.get("action")
        if a == "read":
            from apps.core.timeutil import now

            InAppNotification.objects.filter(user=u, read_at__isnull=True).update(read_at=now())
        elif a == "broadcast" and u.can("notifications.send"):
            try:
                rate_limit(f"broadcast:{u.pk}", 3, 86400)
                msg = request.POST.get("message", "").strip()
                if not 10 <= len(msg) <= 300:
                    raise AppError("BAD_REQUEST", "Message must be 10–300 characters")
                name = get_settings(["business.name"])["business.name"]
                body = f"{msg} -{name} (Reply STOP to opt out)"
                campaign = uuid.uuid4().hex[:12]
                n = 0
                for c in Customer.objects.filter(sms_consent=True).exclude(status="BLOCKED"):
                    if queue_message("promo.offer", "SMS", c.phone, body, f"promo:{campaign}:{c.phone}", campaign):
                        n += 1
                audit(u, "sms.broadcast", "Campaign", campaign, {"recipients": n, "message": msg})
                messages.success(request, f"{n} messages queued")
            except AppError as e:
                messages.error(request, e.message)
        return redirect(f"/panel/notifications/?tab={request.POST.get('tab', 'inbox')}")
    return render(request, "panel/notifications.html", {
        "tab": request.GET.get("tab", "inbox"), "inbox": InAppNotification.objects.filter(user=u)[:50], "logs": NotificationLog.objects.all()[:100],
        "consented": Customer.objects.filter(sms_consent=True).exclude(status="BLOCKED").count(), "can_send": u.can("notifications.send"),
    })


# ───────── Settings ─────────

SETTINGS_FORM = [
    ("Business", [("business.name", "Business name", "text"), ("business.tagline", "Tagline", "text"), ("business.address", "Address", "textarea"), ("business.phone", "Phone", "text"),
                  ("business.whatsapp", "WhatsApp", "text"), ("business.email", "Email", "text"), ("business.website", "Website", "text"), ("business.hours", "Business hours (display)", "text"),
                  ("business.lat", "Latitude", "float"), ("business.lng", "Longitude", "float"), ("business.social", "Social links (JSON)", "json"), ("business.defaultLanguage", "Default language (en / bn)", "text")]),
    ("Branding", []),
    ("Booking", [("booking.holdMinutes", "Checkout slot hold (minutes)", "int"), ("booking.requireAccount", "Require an account to book", "bool"), ("booking.autoConfirmCash", "Auto-confirm cash bookings with no advance", "bool"),
                 ("booking.youtubeVideoUrl", "YouTube video shown on the booking page", "youtube"),
                 ("booking.reminderHoursBefore", "Reminder SMS (hours before)", "int"), ("booking.refundPolicy", "Refund / cancellation policy", "textarea")]),
    ("Payments", [("booking.allowedMethods", "Methods customers can choose online", "methods"), ("payments.manualInstructions", "Payment instructions per method (JSON)", "json")]),
    ("Notifications", [("sms.enabled", "SMS notifications enabled", "bool"), ("sms.senderLabel", "Sender label (display)", "text"), ("notifications.adminPhones", "Admin alert phones (comma separated)", "list")]),
    ("CCTV", [("cctv.requireApproval", "Require staff approval for footage", "bool"), ("cctv.bufferBeforeMinutes", "Buffer before match (min)", "int"), ("cctv.bufferAfterMinutes", "Buffer after match (min)", "int"),
              ("cctv.linkTtlHours", "Footage available for (hours)", "int"), ("cctv.retentionDays", "NVR retention (days)", "int"), ("cctv.maxRequestAgeDays", "Customers can request up to (days after match)", "int")]),
]
METHODS = ["CASH", "BKASH", "NAGAD", "ROCKET", "BANK", "CARD", "OTHER"]


@staff_required("settings.manage")
def settings_view(request):
    section = request.GET.get("tab") or request.POST.get("tab") or "Business"
    fields = dict(SETTINGS_FORM).get(section, SETTINGS_FORM[0][1])
    if section == "Branding":
        if request.method == "POST":
            action = request.POST.get("action")
            try:
                if action == "upload":
                    uploaded = request.FILES.get("logo")
                    if not uploaded:
                        raise ValueError("Choose an image to upload.")
                    image_data, content_type, favicon_data = process_logo_upload(uploaded)
                    SiteBranding.objects.update_or_create(
                        pk=1,
                        defaults={"image_data": image_data, "favicon_data": favicon_data, "content_type": content_type},
                    )
                    audit(request.user, "branding.logo.upload", "SiteBranding", "1", {"content_type": content_type, "size_bytes": len(image_data)})
                    messages.success(request, "Turf profile picture updated")
                elif action == "remove":
                    if SiteBranding.objects.filter(pk=1).delete()[0]:
                        audit(request.user, "branding.logo.remove", "SiteBranding", "1")
                    messages.success(request, "Turf profile picture removed; default branding restored")
                else:
                    raise ValueError("Choose an image action and try again.")
            except ValueError as e:
                messages.error(request, str(e))
            return redirect("/panel/settings/?tab=Branding")

        branding = SiteBranding.objects.only("updated_at").filter(pk=1).first()
        return render(request, "panel/settings.html", {
            "tab": section,
            "sections": [s for s, _ in SETTINGS_FORM],
            "rows": [],
            "methods": METHODS,
            "branding": bool(branding),
            **branding_urls(branding),
        })

    if request.method == "POST":
        try:
            if section == "Booking":
                video_url = request.POST.get("booking.youtubeVideoUrl", "").strip()
                if video_url and not youtube_video_id(video_url):
                    raise AppError("BAD_REQUEST", "Enter a valid YouTube video URL")
            changed = []
            for key, label, kind in fields:
                raw = request.POST.get(key, "")
                if kind == "bool":
                    val = request.POST.get(key) == "on"
                elif kind == "int":
                    if not raw.lstrip("-").isdigit() or not 0 <= int(raw) <= 100000:
                        raise AppError("BAD_REQUEST", f"{label} must be a whole number")
                    val = int(raw)
                elif kind == "float":
                    try:
                        val = float(raw)
                    except ValueError:
                        raise AppError("BAD_REQUEST", f"{label} must be a number")
                elif kind == "json":
                    try:
                        val = json.loads(raw or "{}")
                        assert isinstance(val, dict)
                    except (json.JSONDecodeError, AssertionError):
                        raise AppError("BAD_REQUEST", f"{label} must be a JSON object")
                elif kind == "methods":
                    val = [m for m in request.POST.getlist(key) if m in METHODS] or ["CASH"]
                elif kind == "list":
                    vals = [x.strip() for x in raw.split(",") if x.strip()]
                    val = [normalize_bd_phone(x) for x in vals]
                    if any(v is None for v in val):
                        raise AppError("BAD_REQUEST", "Admin phones must be valid Bangladesh mobile numbers")
                elif kind == "youtube":
                    val = raw.strip()[:1000]
                else:
                    val = raw.strip()[:1000]
                set_setting(key, val)
                changed.append(key)
            audit(request.user, "settings.update", "Setting", section, {"keys": changed})
            messages.success(request, f"{section} settings saved")
        except AppError as e:
            messages.error(request, e.message)
        return redirect(f"/panel/settings/?tab={section}")
    values = get_settings([k for k, _, _ in fields])
    rows = []
    for key, label, kind in fields:
        v = values[key]
        if kind == "json":
            v = json.dumps(v, indent=2, ensure_ascii=False)
        elif kind == "list":
            v = ", ".join(v)
        rows.append({"key": key, "label": label, "kind": kind, "value": v})
    return render(request, "panel/settings.html", {"tab": section, "sections": [s for s, _ in SETTINGS_FORM], "rows": rows, "methods": METHODS})


# ───────── Audit & registrations ─────────


@staff_required("audit.view")
def audit_log(request):
    qs = AuditLog.objects.select_related("actor")
    if request.GET.get("entity"):
        qs = qs.filter(entity=request.GET["entity"])
    if request.GET.get("q"):
        qs = qs.filter(action__icontains=request.GET["q"]) | qs.filter(entity_id=request.GET["q"])
    entities = AuditLog.objects.values("entity").annotate(n=Count("id")).order_by("entity")
    return render(request, "panel/audit.html", {"page": Paginator(qs, 50).get_page(request.GET.get("page")), "entities": entities, "g": request.GET})


@staff_required("events.manage")
def registrations(request):
    if request.method == "POST":
        r = get_object_or_404(EventRegistration.objects.select_related("event"), pk=request.POST.get("id"))
        st = request.POST.get("status")
        if st in ("PENDING", "CONFIRMED", "CANCELLED"):
            r.status = st
            if st == "CONFIRMED" and request.POST.get("paid") == "1":
                r.amount_paid = r.event.fee
            r.save()
            audit(request.user, "registration.update", "EventRegistration", r.pk, {"status": st})
            messages.success(request, "Registration updated")
        return redirect("/panel/registrations/")
    return render(request, "panel/registrations.html", {"rows": EventRegistration.objects.select_related("event", "customer")[:300]})

