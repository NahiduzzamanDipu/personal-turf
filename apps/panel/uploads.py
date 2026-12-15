"""Validated public media uploads (gallery, facility and game images)."""
import uuid
from pathlib import Path

from django.conf import settings

from apps.core.errors import bad_request
from apps.core.timeutil import now

IMAGE = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/avif": ".avif"}
VIDEO = {"video/mp4": ".mp4", "video/webm": ".webm"}


def _sniff(head: bytes, ctype: str) -> bool:
    if ctype == "image/jpeg":
        return head.startswith(b"\xff\xd8\xff")
    if ctype == "image/png":
        return head.startswith(b"\x89PNG")
    if ctype == "image/webp":
        return head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    if ctype in ("image/avif", "video/mp4"):
        return head[4:8] == b"ftyp"
    if ctype == "video/webm":
        return head.startswith(b"\x1a\x45\xdf\xa3")
    return False


def save_upload(f) -> str:
    """Checks declared type, magic bytes and size; stores under MEDIA_ROOT/YYYY-MM/. Returns the URL."""
    ctype = (f.content_type or "").split(";")[0].strip().lower()
    if ctype not in IMAGE and ctype not in VIDEO:
        raise bad_request("Only JPG, PNG, WebP, AVIF, MP4 or WebM files are allowed")
    if f.size <= 0:
        raise bad_request("Uploaded file is empty")
    limit = 8 if ctype in IMAGE else 80
    if f.size > limit * 1024 * 1024:
        raise bad_request(f"File is too large (max {limit} MB)")
    head = f.read(16)
    f.seek(0)
    if not _sniff(head, ctype):
        raise bad_request("File content does not match its type")
    sub = now().strftime("%Y-%m")
    folder = Path(settings.MEDIA_ROOT) / sub
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}{IMAGE.get(ctype) or VIDEO[ctype]}"
    with open(folder / name, "wb") as out:
        for chunk in f.chunks():
            out.write(chunk)
    return f"{settings.MEDIA_URL}{sub}/{name}"
