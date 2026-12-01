from django.conf import settings
from django.db import models


class Setting(models.Model):
    key = models.CharField(max_length=100, primary_key=True)
    value = models.JSONField()
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.key


class SiteBranding(models.Model):
    """Single-site logo stored in the database so it survives ephemeral app filesystems."""
    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    image_data = models.BinaryField()
    favicon_data = models.BinaryField()
    content_type = models.CharField(max_length=32)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return "Site branding"


class AuditLog(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="audit_logs")
    action = models.CharField(max_length=80)
    entity = models.CharField(max_length=60)
    entity_id = models.CharField(max_length=64, blank=True, default="")
    details = models.JSONField(null=True, blank=True)
    ip = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        indexes = [models.Index(fields=["entity", "entity_id"])]
        ordering = ["-created_at"]


class RateLimitHit(models.Model):
    key = models.CharField(max_length=191, primary_key=True)
    count = models.PositiveIntegerField(default=0)
    reset_at = models.DateTimeField()
