import json
import time
import uuid
from dataclasses import dataclass

import requests
from django.db.models import F

from apps.core.timeutil import now
from apps.core.utils import redact, redact_text, redact_url

from .models import ApiLog, Integration


@dataclass
class Result:
    ok: bool
    status: int | None
    text: str
    error: str | None
    duration_ms: int
    request_id: str
    response: requests.Response | None = None


def record(integration_key: str, *, action, method, endpoint, status, duration_ms, success, error=None, request_id=None, retry=0, req_body=None, resp_body=None):
    try:
        ApiLog.objects.create(
            provider=integration_key, action=action[:120], method=method, endpoint=redact_url(endpoint)[:500], status_code=status, duration_ms=duration_ms,
            success=success, error=(error or "")[:500], request_id=request_id or str(uuid.uuid4()), retry_count=retry,
            request_body=json.dumps(redact(req_body))[:2000] if req_body is not None else "", response_body=redact_text(resp_body or "")[:2000],
        )
        upd = {"request_count": F("request_count") + 1}
        if success:
            upd.update(last_success_at=now(), status="OK")
        else:
            upd.update(error_count=F("error_count") + 1, last_error_at=now(), last_error=(error or "")[:300], status="DEGRADED")
        Integration.objects.filter(key=integration_key).update(**upd)
    except Exception:  # noqa: BLE001 — logging must never break the call
        pass


def logged_request(integration_key: str, action: str, method: str, url: str, *, timeout_ms=10000, log_body=None, **kwargs) -> Result:
    """requests wrapper used by every adapter: timeout, ApiLog row (credentials redacted), health counters."""
    rid, started = str(uuid.uuid4()), time.monotonic()
    resp, err = None, None
    try:
        resp = requests.request(method, url, timeout=timeout_ms / 1000, **kwargs)
        if not resp.ok:
            err = f"HTTP {resp.status_code}"
    except requests.Timeout:
        err = f"Timeout after {timeout_ms}ms"
    except requests.RequestException as e:
        err = f"Network error: {e.__class__.__name__}"
    ms = int((time.monotonic() - started) * 1000)
    text = ""
    if resp is not None and not any(t in resp.headers.get("content-type", "") for t in ("video", "octet-stream", "image")):
        text = resp.text
    record(integration_key, action=action, method=method, endpoint=url, status=resp.status_code if resp is not None else None, duration_ms=ms, success=err is None, error=err, request_id=rid, req_body=log_body, resp_body=text)
    return Result(err is None, resp.status_code if resp is not None else None, text, err, ms, rid, resp)
