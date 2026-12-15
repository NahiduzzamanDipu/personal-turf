import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from urllib.parse import parse_qs, urlsplit

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings


def youtube_video_id(url: str | None) -> str | None:
    """Extract a video ID from a supported YouTube URL, or return None."""
    if not url:
        return None
    try:
        parsed = urlsplit(url.strip())
    except ValueError:
        return None
    if parsed.scheme not in {"http", "https"}:
        return None
    host = (parsed.hostname or "").lower()
    video_id = None
    if host in {"youtu.be", "www.youtu.be"}:
        video_id = parsed.path.strip("/").split("/")[0]
    elif host in {"youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"}:
        if parsed.path.rstrip("/") == "/watch":
            video_id = parse_qs(parsed.query).get("v", [None])[0]
        else:
            parts = parsed.path.strip("/").split("/")
            if len(parts) >= 2 and parts[0] in {"embed", "shorts", "live"}:
                video_id = parts[1]
    return video_id if video_id and re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id) else None

# ───────── Money (whole BDT) ─────────


def fmt_bdt(amount: int | None) -> str:
    if amount is None:
        return "—"
    n = abs(int(round(amount)))
    s = str(n)
    if len(s) > 3:  # South Asian grouping: 1,23,456
        head, tail = s[:-3], s[-3:]
        head = re.sub(r"(\d)(?=(\d{2})+$)", r"\1,", head)
        s = f"{head},{tail}"
    return f"{'-' if amount < 0 and n > 0 else ''}৳{s}"


def percent_of(amount: int, pct: int) -> int:
    return int(round(amount * pct / 100))


# ───────── Phones ─────────


def normalize_bd_phone(raw: str | None) -> str | None:
    """Return +8801XXXXXXXXX or None."""
    digits = re.sub(r"\D", "", raw or "")
    if digits.startswith("880"):
        local = digits[3:]
    elif digits.startswith("0"):
        local = digits[1:]
    else:
        local = digits
    if not re.fullmatch(r"1[3-9]\d{8}", local):
        return None
    return f"+880{local}"


def msisdn(phone: str) -> str:
    return phone.lstrip("+")


def mask_phone(phone: str) -> str:
    return f"{phone[:7]}••••{phone[-3:]}" if len(phone) > 8 else phone


# ───────── Crypto ─────────


def _fernet() -> Fernet:
    key = hashlib.sha256(f"enc:{settings.FIELD_ENCRYPTION_KEY}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt(plain: str) -> str:
    return _fernet().encrypt(plain.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except (InvalidToken, ValueError):
        return ""


def sha256(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def sign(data: str, key: str | None = None) -> str:
    return base64.urlsafe_b64encode(hmac.new((key or settings.SECRET_KEY).encode(), data.encode(), hashlib.sha256).digest()).decode().rstrip("=")


def sign_token(payload: dict, ttl_seconds: int) -> str:
    body = base64.urlsafe_b64encode(json.dumps({**payload, "exp": int(time.time()) + ttl_seconds}).encode()).decode().rstrip("=")
    return f"{body}.{sign(body)}"


def verify_token(token: str | None) -> dict | None:
    if not token or "." not in token:
        return None
    body, sig = token.rsplit(".", 1)
    if not hmac.compare_digest(sign(body), sig):
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except (ValueError, json.JSONDecodeError):
        return None
    if not isinstance(data, dict):
        return None
    exp = data.get("exp")
    if isinstance(exp, bool) or not isinstance(exp, int) or exp < time.time():
        return None
    return data


ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"


def human_code(prefix: str, length: int = 6) -> str:
    return f"{prefix}-" + "".join(secrets.choice(ALPHABET) for _ in range(length))


# ───────── Redaction for logs ─────────

SENSITIVE = re.compile(r"(pass(word)?|secret|token|api[_-]?key|authorization|pin|otp|card|cvv)", re.I)


def redact(value, depth: int = 0):
    if depth > 6:
        return "[depth]"
    if isinstance(value, dict):
        return {k: ("[REDACTED]" if SENSITIVE.search(str(k)) else redact(v, depth + 1)) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [redact(v, depth + 1) for v in value]
    if isinstance(value, str) and len(value) > 2000:
        return value[:2000] + "…"
    return value


def redact_url(url: str) -> str:
    return re.sub(r"(?i)([?&](?:api_key|apikey|access_token|auth_token|client_secret|token|password|secret)=)[^&]+", r"\1REDACTED", re.sub(r"//[^/@]+@", "//", url))


def redact_text(s: str) -> str:
    return re.sub(r'(?i)("?(?:password|api_key|apikey|access_token|auth_token|secret_key|authorization|token|secret)"?\s*[:=]\s*)"?[^",&\s<]+"?', r"\1[REDACTED]", s or "")[:4000]


def csv_safe(v) -> str:
    s = "" if v is None else str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s
