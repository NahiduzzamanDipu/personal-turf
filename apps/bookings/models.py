from django.conf import settings
from django.db import models

from .status import BOOKING_STATUSES, STATUS_LABEL


class Customer(models.Model):
    STATUSES = [("ACTIVE", "Active"), ("VIP", "VIP"), ("BLOCKED", "Blocked")]
    name = models.CharField(max_length=80, db_index=True)
    phone = models.CharField(max_length=20, unique=True, help_text="+8801XXXXXXXXX")
    email = models.EmailField(max_length=191, blank=True, null=True)
    photo_url = models.CharField(max_length=500, blank=True, default="")
    user = models.OneToOneField(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="customer")
    status = models.CharField(max_length=10, choices=STATUSES, default="ACTIVE")
    tags = models.CharField(max_length=255, blank=True, default="")
    notes = models.TextField(blank=True, default="")
    sms_consent = models.BooleanField(default=False, help_text="Consented to promotional SMS")
    preferred_language = models.CharField(max_length=5, default="en")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.name} ({self.phone})"

    @property
    def tag_list(self):
        return [t.strip() for t in self.tags.split(",") if t.strip()]


class CustomerActivity(models.Model):
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="activities")
    type = models.CharField(max_length=40)
    message = models.CharField(max_length=255)
    ref_id = models.CharField(max_length=32, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["customer", "created_at"])]


class Booking(models.Model):
    TYPES = [("TURF", "Turf"), ("GAMING", "Gaming")]
    SOURCES = [("WEB", "Web"), ("ADMIN", "Admin"), ("PHONE", "Phone"), ("WALK_IN", "Walk-in"), ("API", "API")]
    PAYMENT_STATUSES = [("UNPAID", "Unpaid"), ("PARTIAL", "Partial"), ("PAID", "Paid"), ("REFUND_PENDING", "Refund pending"), ("REFUNDED", "Refunded")]

    code = models.CharField(max_length=16, unique=True)
    type = models.CharField(max_length=10, choices=TYPES)
    resource_id = models.CharField(max_length=32, db_index=True)
    resource_name = models.CharField(max_length=120)
    game = models.ForeignKey("catalog.Game", null=True, blank=True, on_delete=models.SET_NULL, related_name="bookings")
    game_name = models.CharField(max_length=120, blank=True, default="")
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="bookings")
    local_date = models.DateField(db_index=True, help_text="Asia/Dhaka date of the operating day")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    duration_minutes = models.PositiveIntegerField()
    status = models.CharField(max_length=20, choices=[(s, STATUS_LABEL[s]) for s in BOOKING_STATUSES], db_index=True)
    source = models.CharField(max_length=10, choices=SOURCES, default="WEB")
    players = models.PositiveIntegerField(null=True, blank=True)
    subtotal = models.PositiveIntegerField()
    discount = models.PositiveIntegerField(default=0)
    total = models.PositiveIntegerField()
    deposit_required = models.PositiveIntegerField(default=0)
    amount_paid = models.PositiveIntegerField(default=0)
    amount_refunded = models.PositiveIntegerField(default=0)
    payment_status = models.CharField(max_length=16, choices=PAYMENT_STATUSES, default="UNPAID")
    coupon = models.ForeignKey("catalog.Coupon", null=True, blank=True, on_delete=models.SET_NULL, related_name="bookings")
    customer_note = models.CharField(max_length=500, blank=True, default="")
    internal_note = models.TextField(blank=True, default="")
    checked_in_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancel_reason = models.CharField(max_length=500, blank=True, default="")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="bookings_created")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-starts_at"]
        indexes = [models.Index(fields=["type", "resource_id", "starts_at"])]

    def __str__(self):
        return self.code

    @property
    def net_paid(self):
        return self.amount_paid - self.amount_refunded

    @property
    def due(self):
        return max(0, self.total - self.net_paid)

    @property
    def status_label(self):
        return STATUS_LABEL.get(self.status, self.status)


class BookingItem(models.Model):
    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="items")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    session_key = models.CharField(max_length=40, blank=True, default="")
    price_label = models.CharField(max_length=20)
    unit_price = models.PositiveIntegerField(help_text="Per-hour price applied")
    amount = models.PositiveIntegerField()

    class Meta:
        ordering = ["starts_at"]


class SlotOccupancy(models.Model):
    """One row per occupied slot unit. The unique constraint makes double-booking impossible
    at the database level; checkout holds live here too, with an expiry."""

    KINDS = [("HOLD", "Hold"), ("BOOKING", "Booking"), ("MAINTENANCE", "Maintenance")]
    resource_key = models.CharField(max_length=48)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    kind = models.CharField(max_length=12, choices=KINDS)
    booking = models.ForeignKey(Booking, null=True, blank=True, on_delete=models.CASCADE, related_name="occupancy")
    hold_token = models.CharField(max_length=64, blank=True, default="", db_index=True)
    expires_at = models.DateTimeField(null=True, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["resource_key", "starts_at"], name="uniq_slot_per_resource")]
        indexes = [models.Index(fields=["resource_key", "starts_at", "ends_at"])]


class BookingStatusHistory(models.Model):
    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="history")
    from_status = models.CharField(max_length=20, blank=True, default="")
    to_status = models.CharField(max_length=20)
    note = models.CharField(max_length=500, blank=True, default="")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]


PAYMENT_METHODS = [("CASH", "Cash"), ("BKASH", "bKash"), ("NAGAD", "Nagad"), ("ROCKET", "Rocket"), ("BANK", "Bank transfer"), ("CARD", "Card"), ("GATEWAY", "Online gateway"), ("OTHER", "Other")]
METHOD_LABEL = dict(PAYMENT_METHODS)


class Payment(models.Model):
    STATUSES = [("PENDING_VERIFICATION", "Pending verification"), ("COMPLETED", "Completed"), ("FAILED", "Failed")]
    booking = models.ForeignKey(Booking, null=True, blank=True, on_delete=models.SET_NULL, related_name="payments")
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.SET_NULL, related_name="payments")
    amount = models.PositiveIntegerField()
    method = models.CharField(max_length=10, choices=PAYMENT_METHODS)
    status = models.CharField(max_length=20, choices=STATUSES, default="COMPLETED")
    transaction_id = models.CharField(max_length=64, blank=True, default="")
    receipt_no = models.CharField(max_length=16, unique=True)
    note = models.CharField(max_length=300, blank=True, default="")
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    verified_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]


class Refund(models.Model):
    STATUSES = [("PENDING", "Pending"), ("COMPLETED", "Completed"), ("REJECTED", "Rejected")]
    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="refunds")
    amount = models.PositiveIntegerField()
    method = models.CharField(max_length=10, choices=PAYMENT_METHODS)
    status = models.CharField(max_length=10, choices=STATUSES, default="PENDING")
    reason = models.CharField(max_length=300, blank=True, default="")
    transaction_id = models.CharField(max_length=64, blank=True, default="")
    processed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    processed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
