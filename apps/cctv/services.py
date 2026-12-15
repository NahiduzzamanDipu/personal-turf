import re
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.db import transaction

from apps.core.errors import bad_request, forbidden, not_found
from apps.core.services import audit, get_settings
from apps.core.timeutil import now
from apps.core.utils import decrypt, encrypt, sign_token, verify_token

from .hikvision import HikvisionClient, NvrError, narrow_uri
from .models import CctvChannel, FootageAccessLog, FootageFile, FootageRequest, NvrDevice, NvrLog, TurfCamera

OPEN = ["REQUESTED", "PENDING_REVIEW", "APPROVED", "SEARCHING", "PROCESSING"]


def private_path(key: str) -> Path:
    root = Path(settings.PRIVATE_STORAGE_DIR).resolve()
    p = (root / key).resolve()
    if root not in p.parents:
        raise bad_request("Invalid storage key")
    return p


def footage_window(booking, segment: str, before: int, after: int, custom_start=None, custom_end=None):
    """Pure: the clip window for a booking, with buffers and segment choice."""
    before, after = max(0, before), max(0, after)
    s, e = booking.starts_at, booking.ends_at
    mid = s + (e - s) / 2
    if segment == "CUSTOM":
        if not custom_start or not custom_end:
            raise bad_request("Choose a start and end time")
        if custom_start >= custom_end:
            raise bad_request("End time must be after start time")
        if custom_start < s - timedelta(minutes=before) or custom_end > e + timedelta(minutes=after):
            raise forbidden("You can only request footage within your booked time")
        return custom_start, custom_end
    if segment == "FIRST_HALF":
        return s - timedelta(minutes=before), mid
    if segment == "SECOND_HALF":
        return mid, e + timedelta(minutes=after)
    return s - timedelta(minutes=before), e + timedelta(minutes=after)


def create_request(booking, customer_id, segment="FULL", custom_start=None, custom_end=None, channel_ids=None, note=""):
    from apps.notifications.queue import enqueue
    from apps.notifications.services import notify

    if booking.customer_id != customer_id:  # ownership
        raise not_found("Booking")
    if booking.type != "TURF":
        raise bad_request("Footage is available for turf bookings only")
    if booking.status not in ("COMPLETED", "CHECKED_IN", "IN_PROGRESS") or booking.ends_at > now():
        raise bad_request("Footage can be requested after your match has ended")
    s = get_settings(["cctv.bufferBeforeMinutes", "cctv.bufferAfterMinutes", "cctv.requireApproval", "cctv.maxRequestAgeDays", "cctv.retentionDays"])
    if (now() - booking.ends_at).days > min(s["cctv.maxRequestAgeDays"], s["cctv.retentionDays"]):
        raise bad_request("Recordings for this match are no longer retained")
    if FootageRequest.objects.filter(booking=booking, status__in=OPEN).count() >= 2:
        raise bad_request("You already have footage requests in progress for this booking")
    mapped = list(TurfCamera.objects.filter(facility_id=booking.resource_id, channel__is_enabled=True, channel__nvr__is_active=True).select_related("channel"))
    if not mapped:
        raise bad_request("No cameras are mapped to this turf yet. Please contact the front desk.")
    allowed = {m.channel_id for m in mapped}
    chosen = [int(c) for c in (channel_ids or []) if str(c).isdigit() and int(c) in allowed] or [m.channel_id for m in mapped if m.is_primary] or [mapped[0].channel_id]
    start, end = footage_window(booking, segment, s["cctv.bufferBeforeMinutes"], s["cctv.bufferAfterMinutes"], custom_start, custom_end)
    fr = FootageRequest.objects.create(booking=booking, customer_id=customer_id, segment=segment, starts_at=start, ends_at=end,
                                       status="PENDING_REVIEW" if s["cctv.requireApproval"] else "APPROVED", note=(note or "")[:500])
    fr.channels.set(chosen)
    FootageAccessLog.objects.create(request=fr, actor=f"customer:{customer_id}", action="REQUEST")
    notify("footage.received", footage=fr)
    if fr.status == "APPROVED":
        enqueue("footage.process", {"requestId": fr.pk}, unique_key=f"footage:{fr.pk}:1", max_attempts=3)
    return fr


def review(fr_id, actor, approve: bool, reason=""):
    from apps.notifications.queue import enqueue
    from apps.notifications.services import notify

    fr = FootageRequest.objects.filter(pk=fr_id).first()
    if not fr:
        raise not_found("Footage request")
    if fr.status not in ("REQUESTED", "PENDING_REVIEW", "FAILED"):
        raise bad_request("This request has already been reviewed")
    fr.reviewed_by = actor
    if not approve:
        fr.status, fr.reject_reason = "REJECTED", (reason or "")[:300]
        fr.save()
        audit(actor, "footage.reject", "FootageRequest", fr.pk, {"reason": reason})
        notify("footage.rejected", footage=fr, extra=reason)
        return fr
    fr.status = "APPROVED"
    fr.save()
    audit(actor, "footage.approve", "FootageRequest", fr.pk)
    enqueue("footage.process", {"requestId": fr.pk}, unique_key=f"footage:{fr.pk}:{int(now().timestamp())}", max_attempts=3)
    return fr


def client_for(nvr: NvrDevice) -> HikvisionClient:
    return HikvisionClient(nvr.host, nvr.port, nvr.protocol, nvr.username, decrypt(nvr.password_enc), nvr.time_mode)


def process_footage_request(fr_id):
    """Search recordings on each mapped channel and export clips. If the device can't search/export
    via API, switch to ADMIN_ASSISTED and alert staff — never mark READY without a real file."""
    from apps.integrations.webhooks import emit
    from apps.notifications.services import notify

    fr = FootageRequest.objects.filter(pk=fr_id).first()
    if not fr or fr.status not in ("APPROVED", "SEARCHING", "PROCESSING"):
        return
    FootageRequest.objects.filter(pk=fr.pk).update(status="SEARCHING")
    ttl = get_settings(["cctv.linkTtlHours"])["cctv.linkTtlHours"]
    produced, problems = 0, []
    for ch in fr.channels.select_related("nvr"):
        caps = ch.nvr.capabilities or {}
        if not caps.get("recordSearch") or not caps.get("download"):
            problems.append(f"{ch.name}: device does not support automated export")
            continue
        try:
            client = client_for(ch.nvr)
            segs = client.search(ch.channel_no, fr.starts_at, fr.ends_at)
            if not segs:
                problems.append(f"{ch.name}: no recordings found for this time")
                continue
            FootageRequest.objects.filter(pk=fr.pk).update(status="PROCESSING")
            key = f"footage/{fr.pk}/{ch.pk}.mp4"
            size, ctype = client.download(narrow_uri(segs[0]["uri"], fr.starts_at, fr.ends_at, ch.nvr.time_mode), private_path(key))
            FootageFile.objects.create(request=fr, channel=ch, storage_key=key, size_bytes=size, mime_type="video/mp4" if "mp4" in ctype else ctype[:60], expires_at=now() + timedelta(hours=ttl))
            NvrLog.objects.create(nvr=ch.nvr, level="INFO", message=f"Exported clip for request {fr.pk} ({size} bytes)")
            produced += 1
        except NvrError as e:
            problems.append(f"{ch.name}: {e}")
            NvrLog.objects.create(nvr=ch.nvr, level="ERROR", message=f"Footage {fr.pk}: {e}"[:500])
    fr.refresh_from_db()
    if produced:
        fr.status, fr.admin_note = "READY", "\n".join(problems)
        fr.save()
        notify("footage.ready", footage=fr)
        emit("footage.ready", {"requestId": fr.pk, "bookingId": fr.booking_id})
    else:
        fr.status, fr.mode = "FAILED", "ADMIN_ASSISTED"
        fr.admin_note = "Automatic export unavailable. Export manually from the NVR and upload the clip.\n" + "\n".join(problems)
        fr.save()
        notify("admin.alert", extra=f"Footage request #{fr.pk} needs manual export: {problems[0] if problems else 'unknown error'}", dedupe=f":footage:{fr.pk}")


def attach_manual(fr_id, actor, uploaded_file):
    from apps.notifications.services import notify

    fr = FootageRequest.objects.filter(pk=fr_id).first()
    if not fr:
        raise not_found("Footage request")
    if uploaded_file.content_type not in ("video/mp4", "video/webm", "video/quicktime"):
        raise bad_request("Upload an MP4, WebM or MOV file")
    if uploaded_file.size > 2 * 1024**3:
        raise bad_request("File too large (max 2 GB)")
    ext = {"video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov"}.get(uploaded_file.content_type, ".mp4")
    key = f"footage/{fr.pk}/manual-{int(now().timestamp())}{ext}"
    dest = private_path(key)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with open(dest, "wb") as f:
        for chunk in uploaded_file.chunks():
            f.write(chunk)
    ttl = get_settings(["cctv.linkTtlHours"])["cctv.linkTtlHours"]
    FootageFile.objects.create(request=fr, storage_key=key, size_bytes=uploaded_file.size, mime_type=uploaded_file.content_type, expires_at=now() + timedelta(hours=ttl))
    fr.status, fr.mode, fr.reviewed_by = "READY", "ADMIN_ASSISTED", actor
    fr.save()
    audit(actor, "footage.upload", "FootageRequest", fr.pk)
    notify("footage.ready", footage=fr)


def signed_url(file_id, actor: str, ttl=900) -> str:
    return f"/api/v1/footage/files/{file_id}/?t={sign_token({'f': file_id, 'a': actor}, ttl)}"


def verify_file_token(file_id, token):
    d = verify_token(token)
    return d if d and d.get("f") == file_id else None


def purge_expired_footage() -> int:
    n = 0
    for f in FootageFile.objects.filter(expires_at__lte=now()):
        try:
            private_path(f.storage_key).unlink(missing_ok=True)
        except Exception:  # noqa: BLE001
            pass
        rid = f.request_id
        f.delete()
        n += 1
        if not FootageFile.objects.filter(request_id=rid).exists():
            FootageRequest.objects.filter(pk=rid).update(status="EXPIRED")
    return n


# ───────── Devices ─────────

HOST_RE = re.compile(r"^[a-zA-Z0-9.-]{1,253}$")


def save_nvr(actor, data: dict, nvr: NvrDevice | None = None) -> NvrDevice:
    name = (data.get("name") or "").strip()
    username = (data.get("username") or "").strip()
    if not name or not username:
        raise bad_request("Name and username are required")
    host = re.sub(r"^https?://", "", (data.get("host") or "").strip()).split("/")[0]
    if not HOST_RE.match(host):
        raise bad_request("Enter a hostname or IP address only")
    try:
        port = int(data["port"])
    except (KeyError, TypeError, ValueError):
        raise bad_request("Port must be a number between 1 and 65535")
    if not 1 <= port <= 65535:
        raise bad_request("Port must be between 1 and 65535")
    protocol = (data.get("protocol") or "http").strip().lower()
    if protocol not in ("http", "https"):
        raise bad_request("Protocol must be http or https")
    time_mode = (data.get("time_mode") or "local").strip().lower()
    if time_mode not in ("local", "utc"):
        raise bad_request("Time mode must be local or utc")
    if nvr is None:
        if not data.get("password"):
            raise bad_request("Password is required")
        nvr = NvrDevice()
    nvr.name, nvr.host, nvr.port, nvr.protocol = name, host, port, protocol
    nvr.username, nvr.time_mode = username, time_mode
    if data.get("password"):
        nvr.password_enc = encrypt(data["password"])
    nvr.save()
    audit(actor, "nvr.save", "NvrDevice", nvr.pk, {"host": host, "password_changed": bool(data.get("password"))})
    return nvr


def test_nvr(actor, nvr: NvrDevice) -> tuple[bool, str]:
    client = client_for(nvr)
    try:
        info = client.device_info()
        caps = client.capabilities()
        chans = client.channels() if caps["channelList"] else []
        with transaction.atomic():
            for c in chans:
                CctvChannel.objects.get_or_create(nvr=nvr, channel_no=c["channel_no"], defaults={"name": c["name"]})
        nvr.status, nvr.capabilities = "ONLINE", caps
        nvr.model, nvr.firmware, nvr.serial = info.get("model") or nvr.model, info.get("firmwareVersion") or nvr.firmware, info.get("serialNumber") or nvr.serial
        nvr.last_checked_at, nvr.last_error = now(), ""
        nvr.save()
        msg = f"Connected: {nvr.model or 'unknown model'}; {len(chans)} channels; search={caps['recordSearch']} export={caps['download']}"
        NvrLog.objects.create(nvr=nvr, level="INFO", message=msg)
        audit(actor, "nvr.test", "NvrDevice", nvr.pk, {"ok": True})
        return True, msg
    except NvrError as e:
        nvr.status = "AUTH_FAILED" if "Authentication" in str(e) else "OFFLINE"
        nvr.last_checked_at, nvr.last_error = now(), str(e)[:500]
        nvr.save()
        NvrLog.objects.create(nvr=nvr, level="ERROR", message=str(e)[:500])
        audit(actor, "nvr.test", "NvrDevice", nvr.pk, {"ok": False, "error": str(e)})
        return False, str(e)
