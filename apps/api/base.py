"""Tiny JSON API toolkit: uniform envelope {ok, data | error}, error mapping, form-based validation."""
import json
import logging
from functools import wraps

from django import forms
from django.http import JsonResponse

from apps.core.errors import AppError, forbidden

log = logging.getLogger(__name__)


def ok(data, status=200):
    return JsonResponse({"ok": True, "data": data}, status=status, json_dumps_params={"default": str})


def fail(code, message, status=400, details=None):
    resp = JsonResponse({"ok": False, "error": {"code": code, "message": message, "details": details}}, status=status)
    if status == 429 and isinstance(details, dict) and "retryAfter" in details:
        resp["Retry-After"] = str(details["retryAfter"])
    return resp


def body(request) -> dict:
    if not request.body:
        return {}
    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise AppError("BAD_JSON", "Request body must be valid JSON", 400)
    if not isinstance(data, dict):
        raise AppError("BAD_JSON", "Request body must be a JSON object", 400)
    return data


def validate(form_cls: type[forms.Form], data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("VALIDATION_ERROR", "Expected a JSON object", 422)
    f = form_cls(data)
    if not f.is_valid():
        errs = {k: [str(m) for m in v] for k, v in f.errors.items()}
        first = next(iter(errs.values()))[0] if errs else "Invalid input"
        raise AppError("VALIDATION_ERROR", first, 422, errs)
    return f.cleaned_data


def api(methods=("GET",), perms=None, staff=False):
    """Decorator: method check, optional staff/permission check, AppError → JSON."""

    def deco(view):
        @wraps(view)
        def wrapper(request, *args, **kwargs):
            if request.method not in methods:
                return fail("METHOD_NOT_ALLOWED", "Method not allowed", 405)
            try:
                if staff or perms:
                    u = request.user
                    if not u.is_authenticated:
                        raise AppError("UNAUTHORIZED", "Please sign in", 401)
                    if not u.is_staff_member or (perms and not u.can(*perms)):
                        raise forbidden()
                return view(request, *args, **kwargs)
            except AppError as e:
                return fail(e.code, e.message, e.status, e.details)
            except Exception:  # noqa: BLE001
                log.exception("API error")
                return fail("INTERNAL_ERROR", "Something went wrong. Please try again.", 500)

        return wrapper

    return deco


class JsonListField(forms.Field):
    def __init__(self, max_items=24, **kw):
        self.max_items = max_items
        super().__init__(**kw)

    def to_python(self, value):
        if value in (None, ""):
            return []
        if not isinstance(value, list) or len(value) > self.max_items or not all(isinstance(x, (str, int)) and not isinstance(x, bool) for x in value):
            raise forms.ValidationError("Invalid list")
        return [str(x) for x in value]
