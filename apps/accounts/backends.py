from datetime import timedelta

from django.contrib.auth.backends import BaseBackend
from django.contrib.auth.hashers import make_password

from apps.core.timeutil import now
from apps.core.utils import normalize_bd_phone

from .models import LoginHistory, User

MAX_FAILED = 5
LOCK_MINUTES = 15


class EmailOrPhoneBackend(BaseBackend):
    """Sign in with email or Bangladesh mobile number. Locks the account after repeated failures."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        ident = (username or "").strip()
        phone = normalize_bd_phone(ident)
        user = User.objects.select_related("role").filter(phone=phone).first() if phone else User.objects.select_related("role").filter(email=ident.lower()).first()
        meta = {
            "ip": (request.META.get("REMOTE_ADDR", "") if request else "")[:64],
            "user_agent": (request.META.get("HTTP_USER_AGENT", "") if request else "")[:300],
        }

        def log(success, reason=""):
            LoginHistory.objects.create(user=user, identifier=ident.lower()[:120], success=success, reason=reason, **meta)

        if user is None:
            make_password(password)  # timing parity
            log(False, "unknown_user")
            return None
        if not user.is_active:
            log(False, "inactive")
            return None
        if user.locked_until and user.locked_until > now():
            log(False, "locked")
            if request is not None:
                request.login_error = "Too many failed attempts. Try again in a few minutes."
            return None
        if not user.check_password(password):
            user.failed_logins += 1
            if user.failed_logins >= MAX_FAILED:
                user.failed_logins = 0
                user.locked_until = now() + timedelta(minutes=LOCK_MINUTES)
            user.save(update_fields=["failed_logins", "locked_until"])
            log(False, "bad_password")
            return None
        user.failed_logins = 0
        user.locked_until = None
        user.save(update_fields=["failed_logins", "locked_until"])
        log(True)
        return user

    def get_user(self, user_id):
        return User.objects.select_related("role").filter(pk=user_id, is_active=True).first()
