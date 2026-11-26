from django.db import models


class Integration(models.Model):
    STATUSES = [("UNCONFIGURED", "Unconfigured"), ("OK", "OK"), ("DEGRADED", "Degraded"), ("DOWN", "Down")]
    key = models.CharField(max_length=40, unique=True)
    name = models.CharField(max_length=80)
    provider = models.CharField(max_length=40)
    category = models.CharField(max_length=20)
    is_enabled = models.BooleanField(default=False)
    environment = models.CharField(max_length=12, default="production")
    config = models.JSONField(default=dict, blank=True, help_text="Non-secret configuration")
    secrets_enc = models.TextField(blank=True, default="", help_text="Fernet-encrypted JSON; never sent to the browser")
    timeout_ms = models.PositiveIntegerField(default=10000)
    status = models.CharField(max_length=12, choices=STATUSES, default="UNCONFIGURED")
    last_success_at = models.DateTimeField(null=True, blank=True)
    last_error_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=300, blank=True, default="")
    request_count = models.PositiveIntegerField(default=0)
    error_count = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["category", "name"]

    def __str__(self):
        return self.name


class ApiLog(models.Model):
    provider = models.CharField(max_length=40)
    action = models.CharField(max_length=120)
    method = models.CharField(max_length=10)
    endpoint = models.CharField(max_length=500, help_text="Credentials stripped")
    status_code = models.PositiveIntegerField(null=True, blank=True)
    duration_ms = models.PositiveIntegerField()
    success = models.BooleanField()
    error = models.CharField(max_length=500, blank=True, default="")
    request_id = models.CharField(max_length=40)
    retry_count = models.PositiveIntegerField(default=0)
    request_body = models.TextField(blank=True, default="")
    response_body = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["provider", "created_at"])]


class Webhook(models.Model):
    name = models.CharField(max_length=80)
    url = models.URLField(max_length=500)
    events = models.CharField(max_length=255, help_text="Comma separated: booking.created, booking.status_changed, payment.recorded, footage.ready or *")
    secret = models.CharField(max_length=128, help_text="Signs X-Signature (HMAC-SHA256, base64url)")
    is_active = models.BooleanField(default=True)
    last_status = models.IntegerField(null=True, blank=True)
    last_delivered_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.name
