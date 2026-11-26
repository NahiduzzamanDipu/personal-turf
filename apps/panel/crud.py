"""Config-driven CRUD for the staff panel. Each entry declares model, permission, form fields,
list columns, search and filters; generic views in views_crud.py render list/create/edit/delete."""
from dataclasses import dataclass, field

from django import forms
from django.db.models import Model

from apps.catalog import models as C
from apps.integrations.models import Webhook
from apps.notifications.models import NotificationTemplate
from apps.notifications.services import EVENTS

from .fields import DaysField, DhakaDateTimeField, ImageListField, MinuteField, resource_choices


@dataclass
class Entity:
    key: str
    model: type[Model]
    label: str
    singular: str
    permission: str
    fields: list
    columns: list
    search: list = field(default_factory=list)
    filters: list = field(default_factory=list)
    title: str = "name"
    soft_delete: str | None = None  # boolean field to clear instead of deleting when history exists
    help: str = ""
    image_fields: list = field(default_factory=list)


class StyledModelForm(forms.ModelForm):
    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        for f in self.fields.values():
            if isinstance(f.widget, (forms.CheckboxInput, forms.CheckboxSelectMultiple)):
                continue
            f.widget.attrs.setdefault("class", "input")


def _clean_ranges(form, cd):
    for a, b, msg in (("min_slots", "max_slots", "Min slots cannot exceed max slots"), ("min_players", "max_players", "Min players cannot exceed max players")):
        if cd.get(a) and cd.get(b) and cd[a] > cd[b]:
            form.add_error(b, msg)
    for a, b in (("starts_at", "ends_at"),):
        if cd.get(a) and cd.get(b) and cd[a] >= cd[b]:
            form.add_error(b, "End must be after start")
    if cd.get("type") == "PERCENT" and cd.get("value") and cd["value"] > 100:
        form.add_error("value", "Percentage cannot exceed 100")
    return cd


def make_form(e: Entity):
    overrides = {}
    for name in e.fields:
        if name in ("open_minute", "start_minute"):
            overrides[name] = MinuteField(label=name.replace("_", " ").replace("minute", "").strip().title() or "Opens")
        elif name in ("close_minute", "end_minute"):
            overrides[name] = MinuteField(close=True, label=name.replace("_minute", "").replace("_", " ").title() or "Closes", help_text="00:00 = midnight; earlier than start wraps past midnight")
        elif name in ("images", "gallery"):
            overrides[name] = ImageListField(required=False, label=name.title())
        elif name == "days_of_week":
            overrides[name] = DaysField(label="Days")
        elif name in ("starts_at", "ends_at", "valid_from", "valid_to", "date_from", "date_to", "registration_deadline"):
            req = e.model._meta.get_field(name).null is False
            overrides[name] = DhakaDateTimeField(required=req, label=name.replace("_", " ").capitalize())
        elif name == "resource_id":
            overrides[name] = forms.ChoiceField(choices=[], required=e.key == "maintenance", label="Turf / setup")
        elif name == "resource_ids":
            overrides[name] = forms.MultipleChoiceField(choices=[], required=False, widget=forms.CheckboxSelectMultiple, label="Only these turfs / setups (none = all)")
        elif name == "event":
            overrides[name] = forms.ChoiceField(choices=[(k, f"{v} ({k})") for k, v in EVENTS.items()], label="Event")
        elif name == "secret":
            overrides[name] = forms.CharField(required=False, max_length=128, widget=forms.PasswordInput(render_value=False), help_text="Write-only. Leave blank to keep the current secret.")
        elif name == "date":
            overrides[name] = forms.DateField(widget=forms.DateInput(attrs={"type": "date"}))

    def __init__(self, *a, **kw):
        StyledModelForm.__init__(self, *a, **kw)
        if "resource_id" in self.fields:
            self.fields["resource_id"].choices = resource_choices("— Select —" if e.key == "maintenance" else "— All —")
        if "resource_ids" in self.fields:
            self.fields["resource_ids"].choices = resource_choices()[1:]
            self.initial["resource_ids"] = [str(x) for x in (self.instance.resource_ids or [])]
        if "setups" in self.fields:
            self.fields["setups"].widget = forms.CheckboxSelectMultiple(choices=self.fields["setups"].choices)

    def clean(self):
        cd = _clean_ranges(self, super(form_cls, self).clean())
        if "secret" in cd and not cd.get("secret"):
            if self.instance.pk:
                cd["secret"] = self.instance.secret
            else:
                self.add_error("secret", "Secret is required")
        return cd

    meta = type("Meta", (), {"model": e.model, "fields": e.fields})
    form_cls = type(f"{e.model.__name__}Form", (StyledModelForm,), {**overrides, "Meta": meta, "__init__": __init__, "clean": clean})
    return form_cls


SCHEDULE = ["open_minute", "close_minute", "slot_minutes", "min_slots", "max_slots", "advance_days", "cancel_hours_before", "deposit_percent"]

ENTITIES = {e.key: e for e in [
    Entity("facilities", C.Facility, "Turfs & facilities", "Facility", "facilities.manage",
           ["name", "slug", "kind", "is_bookable", "description", "sport_types", "dimensions", "surface", "capacity", "indoor", "icon", "images", "hourly_price", *SCHEDULE, "buffer_minutes", "sort_order", "is_active"],
           ["name", "kind", "hourly_price", "is_bookable", "is_active"], ["name", "slug"], ["kind"], soft_delete="is_active", image_fields=["images"],
           help="Turfs, courts and amenities. Bookable ones get their own calendar, hours, slot rules and pricing."),
    Entity("maintenance", C.MaintenanceWindow, "Maintenance windows", "Maintenance window", "facilities.manage",
           ["resource_type", "resource_id", "starts_at", "ends_at", "reason"], ["resource_type", "resource_id", "starts_at", "ends_at", "reason"], ["reason"], title="reason",
           help="Overlapping slots show as maintenance and cannot be booked."),
    Entity("sessions", C.SessionCategory, "Session sections", "Session", "pricing.manage",
           ["key", "name", "name_bn", "start_minute", "end_minute", "sort_order", "is_active"], ["name", "start_minute", "end_minute", "is_active"], ["name"],
           help="Morning / Evening / Night / Midnight filters on the booking page. Times are fully configurable."),
    Entity("price-rules", C.PriceRule, "Price rules", "Price rule", "pricing.manage",
           ["name", "label", "resource_type", "resource_id", "days_of_week", "start_minute", "end_minute", "date_from", "date_to", "price_per_hour", "priority", "is_active"],
           ["name", "label", "resource_type", "price_per_hour", "priority", "is_active"], ["name"], ["resource_type", "label"],
           help="The highest-priority matching rule sets each slot's hourly price; otherwise the facility's base price applies."),
    Entity("special-dates", C.SpecialDate, "Holidays & blackouts", "Special date", "pricing.manage",
           ["date", "name", "type", "resource_type", "resource_id", "price_multiplier_pct"], ["date", "name", "type", "price_multiplier_pct"], ["name"], ["type"]),
    Entity("packages", C.Package, "Packages", "Package", "coupons.manage", ["name", "type", "description", "hours", "price", "validity_days", "sort_order", "is_active"], ["name", "type", "hours", "price", "is_active"], ["name"]),
    Entity("game-categories", C.GameCategory, "Game categories", "Category", "gaming.manage_catalog", ["name", "slug", "sort_order", "is_active"], ["name", "slug", "is_active"], ["name"]),
    Entity("games", C.Game, "Games", "Game", "gaming.manage_catalog",
           ["name", "slug", "category", "platform", "description", "cover_url", "gallery", "min_players", "max_players", "hourly_rate", "session_minutes", "package_price", "requirements", "age_rating", "setups", "is_active"],
           ["name", "category", "platform", "hourly_rate", "is_active"], ["name", "platform"], ["category"], soft_delete="is_active", image_fields=["gallery"],
           help="Games are never hard-coded: assign each one to the setups it runs on."),
    Entity("setups", C.GamingSetup, "Gaming setups", "Setup", "gaming.manage_catalog",
           ["name", "slug", "platform_type", "status", "display", "controllers", "accessories", "equipment_details", "images", "hourly_price", *SCHEDULE, "sort_order"],
           ["name", "platform_type", "hourly_price", "status"], ["name"], ["status", "platform_type"], image_fields=["images"],
           help="Bookable stations. Maintenance blocks all slots; Inactive hides the setup."),
    Entity("equipment", C.GamingEquipment, "Gaming equipment", "Equipment", "gaming.manage_catalog", ["name", "type", "serial", "setup", "condition", "notes"], ["name", "type", "setup", "condition"], ["name", "serial"], ["condition"]),
    Entity("coupons", C.Coupon, "Coupons", "Coupon", "coupons.manage",
           ["code", "description", "type", "value", "max_discount", "min_amount", "applies_to", "resource_ids", "customer_tag", "valid_from", "valid_to", "usage_limit", "per_customer_limit", "is_active"],
           ["code", "type", "value", "used_count", "valid_to", "is_active"], ["code", "description"], title="code", soft_delete="is_active"),
    Entity("offers", C.Offer, "Offers", "Offer", "coupons.manage", ["title", "description", "badge", "coupon_code", "starts_at", "ends_at", "is_active"], ["title", "badge", "coupon_code", "ends_at", "is_active"], ["title"], title="title"),
    Entity("events", C.Event, "Events & tournaments", "Event", "events.manage",
           ["title", "slug", "type", "status", "description", "cover_url", "starts_at", "ends_at", "registration_deadline", "fee", "participant_limit", "team_based", "team_size", "registration_open", "rules", "prizes"],
           ["title", "type", "starts_at", "fee", "status"], ["title"], ["status", "type"], title="title", help="Set status to Open to accept registrations on the website."),
    Entity("gallery", C.GalleryItem, "Gallery", "Media item", "content.manage", ["title", "category", "media_type", "url", "thumb_url", "alt", "sort_order", "is_active"], ["title", "category", "media_type", "is_active"], ["title"], ["category"], title="title", image_fields=["url"]),
    Entity("faqs", C.Faq, "FAQs", "FAQ", "content.manage", ["question", "answer", "scope", "sort_order", "is_active"], ["question", "scope", "is_active"], ["question"], title="question"),
    Entity("reviews", C.Review, "Testimonials", "Testimonial", "content.manage", ["name", "rating", "text", "is_published"], ["name", "rating", "is_published"], ["name", "text"]),
    Entity("templates", NotificationTemplate, "Notification templates", "Template", "sms.manage", ["event", "channel", "language", "subject", "body", "is_enabled"], ["event", "channel", "language", "is_enabled"], ["event", "body"], ["channel"], title="event",
           help="Variables: {{customer_name}} {{booking_id}} {{turf_name}} {{gaming_setup}} {{game_name}} {{date}} {{start_time}} {{end_time}} {{duration}} {{price}} {{paid_amount}} {{due_amount}} {{venue_address}} {{booking_status}} {{contact_number}} {{link}}"),
    Entity("webhooks", Webhook, "Webhooks", "Webhook", "integrations.manage", ["name", "url", "events", "secret", "is_active"], ["name", "url", "events", "last_status", "is_active"], ["name", "url"],
           help="Signed POSTs: X-Signature = base64url HMAC-SHA256 of the raw body with the secret."),
]}
