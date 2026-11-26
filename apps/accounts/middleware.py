import re

from apps.core.timeutil import now
from apps.core.utils import sha256

KEY_RE = re.compile(r"^tzk_([a-z0-9]{8})_([\w-]{20,})$")


class ApiKeyMiddleware:
    """`Authorization: Bearer tzk_…` authenticates as the key's creator, limited to the key's scopes.
    Token requests are not cookie-based, so CSRF checks are skipped for them."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        auth = request.META.get("HTTP_AUTHORIZATION", "")
        if auth.startswith("Bearer tzk_"):
            from .models import ApiKey

            raw = auth[7:].strip()
            m = KEY_RE.match(raw)
            key = ApiKey.objects.select_related("created_by__role").filter(prefix=m.group(1)).first() if m else None
            if key and not key.revoked_at and key.key_hash == sha256(raw) and key.created_by.is_active:
                user = key.created_by
                user._api_scopes = list(key.scopes)
                user._perm_cache = set(key.scopes)
                request.user = user
                request.api_key = key
                request._dont_enforce_csrf_checks = True
                if not key.last_used_at or (now() - key.last_used_at).total_seconds() > 60:
                    ApiKey.objects.filter(pk=key.pk).update(last_used_at=now())
        return self.get_response(request)
