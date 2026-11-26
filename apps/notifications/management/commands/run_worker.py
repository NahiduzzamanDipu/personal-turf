import signal
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from apps.notifications.handlers import HANDLERS, housekeeping
from apps.notifications.queue import run_due_jobs


class Command(BaseCommand):
    help = "Background worker: SMS/email delivery, reminders, footage export, webhooks, housekeeping."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Process due jobs once and exit (for cron)")

    def handle(self, *args, **opts):
        stop = {"v": False}
        signal.signal(signal.SIGINT, lambda *_: stop.update(v=True))
        signal.signal(signal.SIGTERM, lambda *_: stop.update(v=True))
        state, last_hk = {}, 0.0
        self.stdout.write("[worker] started")
        while not stop["v"]:
            close_old_connections()
            for r in run_due_jobs(HANDLERS):
                self.stdout.write(f"[worker] {r['type']} #{r['id']} {'ok' if r['ok'] else 'failed: ' + r.get('error', '')}")
            if time.time() - last_hk > 60 or opts["once"]:
                h = housekeeping(state)
                if any(h.values()):
                    self.stdout.write(f"[worker] housekeeping {h}")
                last_hk = time.time()
            if opts["once"]:
                break
            time.sleep(3)
        self.stdout.write("[worker] stopped")
