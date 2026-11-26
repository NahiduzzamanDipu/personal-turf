from django.conf import settings
from django.db import models


class NvrDevice(models.Model):
    STATUSES = [("UNKNOWN", "Unknown"), ("ONLINE", "Online"), ("OFFLINE", "Offline"), ("AUTH_FAILED", "Auth failed")]
    name = models.CharField(max_length=80)
    host = models.CharField(max_length=253)
    port = models.PositiveIntegerField(default=80)
    protocol = models.CharField(max_length=5, choices=[("http", "HTTP"), ("https", "HTTPS")], default="http")
    username = models.CharField(max_length=64)
    password_enc = models.TextField(help_text="Encrypted; never sent to the browser")
    model = models.CharField(max_length=80, blank=True, default="")
    firmware = models.CharField(max_length=80, blank=True, default="")
    serial = models.CharField(max_length=80, blank=True, default="")
    status = models.CharField(max_length=12, choices=STATUSES, default="UNKNOWN")
    capabilities = models.JSONField(default=dict, blank=True)
    time_mode = models.CharField(max_length=5, choices=[("local", "Device local time (Asia/Dhaka)"), ("utc", "UTC")], default="local")
    last_checked_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=500, blank=True, default="")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return self.name


class CctvChannel(models.Model):
    nvr = models.ForeignKey(NvrDevice, on_delete=models.CASCADE, related_name="channels")
    channel_no = models.PositiveIntegerField(help_text="ISAPI track id = channel_no*100+1 (main stream)")
    name = models.CharField(max_length=80)
    is_enabled = models.BooleanField(default=True)

    class Meta:
        ordering = ["nvr", "channel_no"]
        constraints = [models.UniqueConstraint(fields=["nvr", "channel_no"], name="uniq_nvr_channel")]

    def __str__(self):
        return f"{self.nvr.name} · CH{self.channel_no} {self.name}"


class TurfCamera(models.Model):
    facility = models.ForeignKey("catalog.Facility", on_delete=models.CASCADE, related_name="cameras")
    channel = models.ForeignKey(CctvChannel, on_delete=models.CASCADE, related_name="turfs")
    is_primary = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["facility", "channel"], name="uniq_turf_camera")]


class NvrLog(models.Model):
    nvr = models.ForeignKey(NvrDevice, on_delete=models.CASCADE, related_name="logs")
    level = models.CharField(max_length=5)
    message = models.CharField(max_length=500)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class FootageRequest(models.Model):
    STATUSES = [(s, s.replace("_", " ").title()) for s in ["REQUESTED", "PENDING_REVIEW", "APPROVED", "SEARCHING", "PROCESSING", "READY", "FAILED", "REJECTED", "EXPIRED"]]
    SEGMENTS = [("FULL", "Full match"), ("FIRST_HALF", "First half"), ("SECOND_HALF", "Second half"), ("CUSTOM", "Custom time range")]
    booking = models.ForeignKey("bookings.Booking", on_delete=models.CASCADE, related_name="footage_requests")
    customer = models.ForeignKey("bookings.Customer", on_delete=models.PROTECT, related_name="footage_requests")
    segment = models.CharField(max_length=12, choices=SEGMENTS, default="FULL")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    channels = models.ManyToManyField(CctvChannel, blank=True)
    status = models.CharField(max_length=16, choices=STATUSES, default="REQUESTED", db_index=True)
    mode = models.CharField(max_length=16, choices=[("AUTOMATIC", "Automatic"), ("ADMIN_ASSISTED", "Admin assisted")], default="AUTOMATIC")
    note = models.CharField(max_length=500, blank=True, default="")
    admin_note = models.TextField(blank=True, default="")
    reject_reason = models.CharField(max_length=300, blank=True, default="")
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]


class FootageFile(models.Model):
    request = models.ForeignKey(FootageRequest, on_delete=models.CASCADE, related_name="files")
    channel = models.ForeignKey(CctvChannel, null=True, blank=True, on_delete=models.SET_NULL)
    storage_key = models.CharField(max_length=300, help_text="Path inside private storage")
    size_bytes = models.BigIntegerField(null=True, blank=True)
    mime_type = models.CharField(max_length=60, default="video/mp4")
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)


class FootageAccessLog(models.Model):
    request = models.ForeignKey(FootageRequest, on_delete=models.CASCADE, related_name="access_logs")
    file = models.ForeignKey(FootageFile, null=True, blank=True, on_delete=models.SET_NULL)
    actor = models.CharField(max_length=60)
    action = models.CharField(max_length=20)
    ip = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
