import hmac
import time

from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt


@csrf_exempt
def cron(request):
    """Runs due background jobs once (SMS, reminders, footage export, webhooks, cleanup).

    Free hosting tiers have no always-on worker, so an external scheduler (the GitHub Actions
    workflow in .github/workflows/cron.yml) calls this every few minutes with the shared token.
    On a server with a worker process (python manage.py run_worker) this endpoint isn't needed.
    """
    token = request.headers.get("X-Cron-Token", "")
    if not settings.CRON_TOKEN or not hmac.compare_digest(token, settings.CRON_TOKEN):
        return JsonResponse({"ok": False, "error": "forbidden"}, status=403)
    from apps.notifications.handlers import HANDLERS, housekeeping
    from apps.notifications.queue import run_due_jobs

    started, results = time.monotonic(), []
    # Keep each call short: drain jobs for up to ~20 seconds.
    while time.monotonic() - started < 20:
        batch = run_due_jobs(HANDLERS, limit=25)
        results += batch
        if not batch:
            break
    hk = housekeeping({})
    return JsonResponse({"ok": True, "jobs": len(results), "failed": sum(not r["ok"] for r in results), "housekeeping": hk})


def healthz(request):
    """Liveness check for the hosting platform (also verifies the database answers)."""
    from django.db import connection

    with connection.cursor() as c:
        c.execute("SELECT 1")
    return JsonResponse({"ok": True})
