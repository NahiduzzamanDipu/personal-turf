import time
import uuid

from django.core.mail import EmailMessage
from django.core.mail.backends.smtp import EmailBackend

from .http import record
from .registry import load


class SmtpProvider:
    name = "SMTP"

    def __init__(self, cfg, password, timeout_ms):
        port = int(cfg.get("port") or 587)
        self.from_addr, self.host, self.port = cfg["from"], cfg["host"], port
        self.backend = EmailBackend(host=cfg["host"], port=port, username=cfg.get("user") or None, password=password or None,
                                    use_tls=port != 465, use_ssl=port == 465, timeout=timeout_ms / 1000)

    def send(self, to, subject, text):
        started = time.monotonic()
        endpoint = f"smtp://{self.host}:{self.port}"
        try:
            EmailMessage(subject, text, self.from_addr, [to], connection=self.backend).send()
            record("email.smtp", action="send", method="SMTP", endpoint=endpoint, status=250, duration_ms=int((time.monotonic() - started) * 1000), success=True, request_id=str(uuid.uuid4()))
        except Exception as e:
            record("email.smtp", action="send", method="SMTP", endpoint=endpoint, status=None, duration_ms=int((time.monotonic() - started) * 1000), success=False, error=str(e), request_id=str(uuid.uuid4()))
            raise


def get_email_provider():
    i = load("email.smtp")
    if not i or not i["enabled"] or not i["config"].get("host") or not i["config"].get("from"):
        return None
    return SmtpProvider(i["config"], i["secrets"].get("pass"), i["timeout_ms"])
