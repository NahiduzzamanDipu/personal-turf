from django.conf import settings
from django.db import models

CHANNELS = [("SMS", "SMS"), ("EMAIL", "Email"), ("IN_APP", "In-app")]


class NotificationTemplate(models.Model):
    event = models.CharField(max_length=40)
    channel = models.CharField(max_length=10, choices=CHANNELS, default="SMS")
    language = models.CharField(max_length=5, choices=[("en", "English"), ("bn", "বাংলা")], default="en")
    subject = models.CharField(max_length=200, blank=True, default="", help_text="Email subject / in-app title")
    body = models.TextField()
    is_enabled = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["event", "channel"]
        constraints = [models.UniqueConstraint(fields=["event", "channel", "language"], name="uniq_template")]

    def __str__(self):
        return f"{self.event} · {self.channel}"


class NotificationLog(models.Model):
    STATUSES = [("QUEUED", "Queued"), ("SENT", "Sent"), ("FAILED", "Failed"), ("SKIPPED", "Skipped")]
    event = models.CharField(max_length=40)
    channel = models.CharField(max_length=10, choices=CHANNELS)
    recipient = models.CharField(max_length=191)
    body = models.TextField()
    status = models.CharField(max_length=10, choices=STATUSES, default="QUEUED")
    provider = models.CharField(max_length=40, blank=True, default="")
    provider_ref = models.CharField(max_length=80, blank=True, default="")
    error = models.CharField(max_length=500, blank=True, default="")
    attempts = models.PositiveIntegerField(default=0)
    idempotency_key = models.CharField(max_length=191, unique=True, help_text="Prevents duplicate sends")
    ref_id = models.CharField(max_length=64, blank=True, default="")
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "created_at"])]


class InAppNotification(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    title = models.CharField(max_length=200)
    body = models.CharField(max_length=500)
    link = models.CharField(max_length=300, blank=True, default="")
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "read_at"])]


class Job(models.Model):
    """DB-backed queue (SMS, reminders, footage export, webhooks). Run: python manage.py run_worker"""

    STATUSES = [("PENDING", "Pending"), ("RUNNING", "Running"), ("DONE", "Done"), ("FAILED", "Failed")]
    type = models.CharField(max_length=40)
    payload = models.JSONField(default=dict)
    status = models.CharField(max_length=10, choices=STATUSES, default="PENDING")
    attempts = models.PositiveIntegerField(default=0)
    max_attempts = models.PositiveIntegerField(default=5)
    run_at = models.DateTimeField()
    locked_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=1000, blank=True, default="")
    unique_key = models.CharField(max_length=191, unique=True, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=["status", "run_at"])]
