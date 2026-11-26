import logging
from datetime import timedelta

from django.db import IntegrityError
from django.db.models import F

from apps.core.timeutil import now

from .models import Job

log = logging.getLogger(__name__)


class PermanentJobError(Exception):
    """Raise from a handler to stop retrying."""


def enqueue(type_: str, payload: dict, run_at=None, unique_key: str | None = None, max_attempts: int = 5) -> Job:
    if unique_key:
        existing = Job.objects.filter(unique_key=unique_key).first()
        if existing:
            return existing
    try:
        return Job.objects.create(type=type_, payload=payload, run_at=run_at or now(), unique_key=unique_key, max_attempts=max_attempts)
    except IntegrityError:
        return Job.objects.get(unique_key=unique_key)


def backoff(attempt: int) -> timedelta:
    """30s, 2m, 8m, 32m … capped at 2h."""
    return timedelta(seconds=min(30 * 4 ** max(0, attempt - 1), 7200))


def run_due_jobs(handlers: dict, limit: int = 25) -> list[dict]:
    t = now()
    Job.objects.filter(status="RUNNING", locked_at__lt=t - timedelta(minutes=10)).update(status="PENDING")  # crashed workers
    results = []
    for job in list(Job.objects.filter(status="PENDING", run_at__lte=t).order_by("run_at")[:limit]):
        # Conditional claim: only one worker can flip PENDING → RUNNING.
        if not Job.objects.filter(pk=job.pk, status="PENDING").update(status="RUNNING", locked_at=now(), attempts=F("attempts") + 1):
            continue
        job.refresh_from_db()
        try:
            handler = handlers.get(job.type)
            if not handler:
                raise PermanentJobError(f"No handler for {job.type}")
            handler(job.payload)
            Job.objects.filter(pk=job.pk).update(status="DONE", last_error="")
            results.append({"id": job.pk, "type": job.type, "ok": True})
        except Exception as e:  # noqa: BLE001 — every failure is recorded and retried
            final = isinstance(e, PermanentJobError) or job.attempts >= job.max_attempts
            Job.objects.filter(pk=job.pk).update(status="FAILED" if final else "PENDING", last_error=str(e)[:1000], run_at=now() + backoff(job.attempts))
            results.append({"id": job.pk, "type": job.type, "ok": False, "error": str(e)})
            log.warning("job %s %s failed: %s", job.pk, job.type, e)
    return results
