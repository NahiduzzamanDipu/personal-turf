"""Bookable resources, pricing configuration, gaming catalog, offers, events and site content.

Minutes are minutes from local (Asia/Dhaka) midnight. A close time earlier than or equal to the
open time means the operating day runs past midnight. Money is whole BDT.
"""
from django.db import models

DAYS_ALL = "0,1,2,3,4,5,6"  # 0 = Sunday


class ScheduleMixin(models.Model):
    open_minute = models.PositiveIntegerField(default=360)
    close_minute = models.PositiveIntegerField(default=1440, help_text="Earlier than opening = runs past midnight")
    slot_minutes = models.PositiveIntegerField(default=60)
    min_slots = models.PositiveIntegerField(default=1)
    max_slots = models.PositiveIntegerField(default=4)
    advance_days = models.PositiveIntegerField(default=30)
    cancel_hours_before = models.PositiveIntegerField(default=12)
    deposit_percent = models.PositiveIntegerField(default=30)

    class Meta:
        abstract = True


class Facility(ScheduleMixin):
    KINDS = [("TURF", "Turf"), ("COURT", "Court"), ("GAMING_ZONE", "Gaming zone"), ("AMENITY", "Amenity")]
    ICONS = [("gamepad", "Gaming"), ("sofa", "Lounge"), ("car", "Parking"), ("shower", "Washroom"), ("lock", "Lockers"), ("cross", "First aid")]
    slug = models.SlugField(max_length=80, unique=True)
    name = models.CharField(max_length=120)
    kind = models.CharField(max_length=20, choices=KINDS, default="TURF")
    is_bookable = models.BooleanField(default=False)
    description = models.TextField(blank=True, default="")
    sport_types = models.CharField(max_length=200, blank=True, default="", help_text="Comma separated")
    dimensions = models.CharField(max_length=80, blank=True, default="")
    surface = models.CharField(max_length=120, blank=True, default="")
    capacity = models.PositiveIntegerField(null=True, blank=True)
    indoor = models.BooleanField(default=False)
    icon = models.CharField(max_length=20, choices=ICONS, blank=True, default="")
    images = models.JSONField(default=list, blank=True)
    hourly_price = models.PositiveIntegerField(default=0)
    buffer_minutes = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    sort_order = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "id"]
        verbose_name_plural = "facilities"

    def __str__(self):
        return self.name

    @property
    def first_image(self):
        return self.images[0] if self.images else None

    @property
    def sports(self):
        return [s.strip() for s in self.sport_types.split(",") if s.strip()]


class SessionCategory(models.Model):
    key = models.SlugField(max_length=40, unique=True)
    name = models.CharField(max_length=60)
    name_bn = models.CharField(max_length=60, blank=True, default="")
    start_minute = models.PositiveIntegerField()
    end_minute = models.PositiveIntegerField(help_text="May be earlier than start (wraps past midnight)")
    sort_order = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["sort_order", "id"]
        verbose_name_plural = "session categories"

    def __str__(self):
        return self.name


RESOURCE_TYPES = [("TURF", "Turf"), ("GAMING", "Gaming")]


class PriceRule(models.Model):
    LABELS = [("STANDARD", "Standard"), ("PEAK", "Peak"), ("OFF_PEAK", "Off-peak"), ("WEEKEND", "Weekend"), ("HOLIDAY", "Holiday"), ("SPECIAL", "Special")]
    name = models.CharField(max_length=80)
    label = models.CharField(max_length=20, choices=LABELS, default="PEAK")
    resource_type = models.CharField(max_length=10, choices=RESOURCE_TYPES, default="TURF")
    resource_id = models.CharField(max_length=32, blank=True, default="", help_text="Blank = all turfs / setups")
    days_of_week = models.CharField(max_length=20, default=DAYS_ALL)
    start_minute = models.PositiveIntegerField(default=0)
    end_minute = models.PositiveIntegerField(default=1440)
    date_from = models.DateTimeField(null=True, blank=True)
    date_to = models.DateTimeField(null=True, blank=True)
    price_per_hour = models.PositiveIntegerField()
    priority = models.IntegerField(default=10, help_text="Higher wins when rules overlap")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["resource_type", "-priority"]
        indexes = [models.Index(fields=["resource_type", "resource_id"])]

    def __str__(self):
        return self.name


class SpecialDate(models.Model):
    TYPES = [("HOLIDAY", "Holiday"), ("BLACKOUT", "Blackout / closed"), ("EVENT", "Event day")]
    date = models.DateField(db_index=True)
    type = models.CharField(max_length=10, choices=TYPES, default="HOLIDAY")
    name = models.CharField(max_length=80)
    resource_type = models.CharField(max_length=10, choices=RESOURCE_TYPES, blank=True, default="")
    resource_id = models.CharField(max_length=32, blank=True, default="")
    price_multiplier_pct = models.PositiveIntegerField(null=True, blank=True, help_text="e.g. 120 = +20%")

    class Meta:
        ordering = ["date"]

    def __str__(self):
        return f"{self.name} ({self.date})"


class MaintenanceWindow(models.Model):
    resource_type = models.CharField(max_length=10, choices=RESOURCE_TYPES, default="TURF")
    resource_id = models.CharField(max_length=32)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    reason = models.CharField(max_length=200, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-starts_at"]
        indexes = [models.Index(fields=["resource_type", "resource_id", "starts_at"])]


# ───────── Gaming ─────────


class GameCategory(models.Model):
    slug = models.SlugField(max_length=60, unique=True)
    name = models.CharField(max_length=60)
    sort_order = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["sort_order", "id"]
        verbose_name_plural = "game categories"

    def __str__(self):
        return self.name


class GamingSetup(ScheduleMixin):
    PLATFORMS = [("PS5", "PS5"), ("PS4", "PS4"), ("XBOX", "Xbox"), ("PC", "PC"), ("RACING_SIM", "Racing simulator"), ("VR", "VR"), ("OTHER", "Other")]
    STATUSES = [("ACTIVE", "Active"), ("MAINTENANCE", "Maintenance"), ("INACTIVE", "Inactive")]
    slug = models.SlugField(max_length=60, unique=True)
    name = models.CharField(max_length=80)
    platform_type = models.CharField(max_length=20, choices=PLATFORMS, default="PS5")
    display = models.CharField(max_length=120, blank=True, default="")
    controllers = models.PositiveIntegerField(default=2)
    accessories = models.CharField(max_length=255, blank=True, default="")
    equipment_details = models.TextField(blank=True, default="")
    hourly_price = models.PositiveIntegerField()
    images = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=12, choices=STATUSES, default="ACTIVE")
    sort_order = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "id"]

    def __str__(self):
        return self.name

    @property
    def first_image(self):
        return self.images[0] if self.images else None


class Game(models.Model):
    slug = models.SlugField(max_length=80, unique=True)
    name = models.CharField(max_length=120)
    category = models.ForeignKey(GameCategory, on_delete=models.PROTECT, related_name="games")
    platform = models.CharField(max_length=60)
    description = models.TextField(blank=True, default="")
    cover_url = models.CharField(max_length=500, blank=True, default="")
    gallery = models.JSONField(default=list, blank=True)
    min_players = models.PositiveIntegerField(default=1)
    max_players = models.PositiveIntegerField(default=2)
    hourly_rate = models.PositiveIntegerField(null=True, blank=True, help_text="Overrides the setup's rate when set")
    session_minutes = models.PositiveIntegerField(default=60)
    package_price = models.PositiveIntegerField(null=True, blank=True)
    requirements = models.TextField(blank=True, default="")
    age_rating = models.CharField(max_length=10, blank=True, default="")
    setups = models.ManyToManyField(GamingSetup, blank=True, related_name="games")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class GamingEquipment(models.Model):
    TYPES = [(t, t.replace("_", " ").title()) for t in ["CONTROLLER", "HEADSET", "WHEEL", "PEDALS", "MONITOR", "CONSOLE", "PC", "VR_HEADSET", "OTHER"]]
    CONDITIONS = [("GOOD", "Good"), ("WORN", "Worn"), ("BROKEN", "Broken")]
    name = models.CharField(max_length=80)
    type = models.CharField(max_length=20, choices=TYPES, default="CONTROLLER")
    serial = models.CharField(max_length=80, blank=True, default="")
    setup = models.ForeignKey(GamingSetup, null=True, blank=True, on_delete=models.SET_NULL, related_name="equipment")
    condition = models.CharField(max_length=10, choices=CONDITIONS, default="GOOD")
    notes = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        verbose_name_plural = "gaming equipment"

    def __str__(self):
        return self.name


# ───────── Offers ─────────


class Coupon(models.Model):
    TYPES = [("PERCENT", "Percentage"), ("FIXED", "Fixed amount")]
    APPLIES = [("ALL", "All"), ("TURF", "Turf"), ("GAMING", "Gaming")]
    code = models.CharField(max_length=40, unique=True)
    description = models.CharField(max_length=200, blank=True, default="")
    type = models.CharField(max_length=10, choices=TYPES, default="PERCENT")
    value = models.PositiveIntegerField()
    max_discount = models.PositiveIntegerField(null=True, blank=True)
    min_amount = models.PositiveIntegerField(default=0)
    applies_to = models.CharField(max_length=10, choices=APPLIES, default="ALL")
    resource_ids = models.JSONField(default=list, blank=True, help_text="Empty = all turfs / setups")
    customer_tag = models.CharField(max_length=40, blank=True, default="", help_text="e.g. VIP")
    valid_from = models.DateTimeField(null=True, blank=True)
    valid_to = models.DateTimeField(null=True, blank=True)
    usage_limit = models.PositiveIntegerField(null=True, blank=True)
    per_customer_limit = models.PositiveIntegerField(null=True, blank=True)
    used_count = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.code


class Package(models.Model):
    TYPES = [("TURF", "Turf"), ("GAMING", "Gaming"), ("BUNDLE", "Bundle")]
    name = models.CharField(max_length=80)
    type = models.CharField(max_length=10, choices=TYPES, default="TURF")
    description = models.TextField(blank=True, default="")
    hours = models.PositiveIntegerField()
    price = models.PositiveIntegerField()
    validity_days = models.PositiveIntegerField(default=30)
    is_active = models.BooleanField(default=True)
    sort_order = models.IntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "id"]

    def __str__(self):
        return self.name


class Offer(models.Model):
    title = models.CharField(max_length=120)
    description = models.TextField(blank=True, default="")
    badge = models.CharField(max_length=40, blank=True, default="")
    coupon_code = models.CharField(max_length=40, blank=True, default="")
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.title


# ───────── Events ─────────


class Event(models.Model):
    TYPES = [(t, t.replace("_", " ").title()) for t in ["FOOTBALL_TOURNAMENT", "GAMING_TOURNAMENT", "SPECIAL", "PRIVATE", "PROMOTIONAL", "COMMUNITY"]]
    STATUSES = [(s, s.title()) for s in ["DRAFT", "OPEN", "CLOSED", "ONGOING", "COMPLETED", "CANCELLED"]]
    slug = models.SlugField(max_length=80, unique=True)
    title = models.CharField(max_length=120)
    type = models.CharField(max_length=24, choices=TYPES, default="FOOTBALL_TOURNAMENT")
    description = models.TextField(blank=True, default="")
    cover_url = models.CharField(max_length=500, blank=True, default="")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    registration_deadline = models.DateTimeField(null=True, blank=True)
    fee = models.PositiveIntegerField(default=0)
    participant_limit = models.PositiveIntegerField(null=True, blank=True)
    team_based = models.BooleanField(default=False)
    team_size = models.PositiveIntegerField(null=True, blank=True)
    rules = models.TextField(blank=True, default="")
    prizes = models.TextField(blank=True, default="")
    status = models.CharField(max_length=12, choices=STATUSES, default="DRAFT")
    registration_open = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-starts_at"]

    def __str__(self):
        return self.title


class EventRegistration(models.Model):
    STATUSES = [("PENDING", "Pending"), ("CONFIRMED", "Confirmed"), ("CANCELLED", "Cancelled")]
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name="registrations")
    customer = models.ForeignKey("bookings.Customer", on_delete=models.PROTECT, related_name="registrations")
    team_name = models.CharField(max_length=80, blank=True, default="")
    members = models.TextField(blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUSES, default="PENDING")
    amount_paid = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["event", "customer"], name="uniq_event_customer")]


# ───────── Content ─────────


class GalleryItem(models.Model):
    CATEGORIES = [("TURF", "Turf"), ("GAMING", "Gaming"), ("EVENTS", "Events"), ("FACILITY", "Facility")]
    title = models.CharField(max_length=120)
    category = models.CharField(max_length=10, choices=CATEGORIES, default="TURF")
    media_type = models.CharField(max_length=5, choices=[("IMAGE", "Image"), ("VIDEO", "Video")], default="IMAGE")
    url = models.CharField(max_length=500)
    thumb_url = models.CharField(max_length=500, blank=True, default="")
    alt = models.CharField(max_length=200, blank=True, default="")
    sort_order = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["sort_order", "id"]

    def __str__(self):
        return self.title


class Review(models.Model):
    customer = models.ForeignKey("bookings.Customer", null=True, blank=True, on_delete=models.SET_NULL)
    name = models.CharField(max_length=80)
    rating = models.PositiveSmallIntegerField(default=5)
    text = models.TextField()
    is_published = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.name


class Faq(models.Model):
    SCOPES = [("GENERAL", "General"), ("BOOKING", "Booking"), ("GAMING", "Gaming")]
    scope = models.CharField(max_length=10, choices=SCOPES, default="GENERAL")
    question = models.CharField(max_length=255)
    answer = models.TextField()
    sort_order = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["sort_order", "id"]
        verbose_name = "FAQ"

    def __str__(self):
        return self.question


class ContactMessage(models.Model):
    name = models.CharField(max_length=80)
    phone = models.CharField(max_length=20)
    email = models.EmailField(blank=True, default="")
    message = models.TextField()
    status = models.CharField(max_length=10, default="NEW")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
