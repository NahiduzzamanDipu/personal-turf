"""Form fields/widgets for the staff panel (Dhaka-aware times, image lists, weekday pickers)."""
from datetime import datetime

from django import forms

from apps.core.timeutil import DHAKA, hhmm, parse_hhmm


class MinuteField(forms.Field):
    """Minutes from local midnight, edited as HH:MM. 00:00 for a closing time means midnight (1440)."""

    widget = forms.TimeInput(attrs={"type": "time", "step": 900})

    def __init__(self, *a, close=False, **kw):
        self.close = close
        super().__init__(*a, **kw)

    def prepare_value(self, value):
        if value in (None, ""):
            return ""
        return hhmm(int(value)) if not isinstance(value, str) else value

    def to_python(self, value):
        if value in (None, ""):
            return None
        try:
            m = parse_hhmm(str(value))
        except ValueError:
            raise forms.ValidationError("Enter a time like 18:30")
        if not 0 <= m <= 1440:
            raise forms.ValidationError("Invalid time")
        return 1440 if (self.close and m == 0) else m


class DhakaDateTimeField(forms.DateTimeField):
    """datetime-local input interpreted as Asia/Dhaka wall time regardless of browser timezone."""

    widget = forms.DateTimeInput(attrs={"type": "datetime-local"}, format="%Y-%m-%dT%H:%M")

    def __init__(self, *a, **kw):
        kw.setdefault("input_formats", ["%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M"])
        super().__init__(*a, **kw)

    def prepare_value(self, value):
        if isinstance(value, datetime):
            return value.astimezone(DHAKA).strftime("%Y-%m-%dT%H:%M")
        return value

    def to_python(self, value):
        v = super().to_python(value)
        return v.replace(tzinfo=DHAKA) if v and v.tzinfo is None else v


class ImageListField(forms.Field):
    """JSON list of URLs, edited one per line. Uploaded files are appended by the view."""

    widget = forms.Textarea(attrs={"rows": 2, "placeholder": "/media/… or https://… (one per line)"})

    def prepare_value(self, value):
        return "\n".join(value) if isinstance(value, list) else (value or "")

    def to_python(self, value):
        if isinstance(value, list):
            return value
        urls = [u.strip() for u in (value or "").splitlines() if u.strip()]
        for u in urls:
            if not (u.startswith("/") or u.startswith("https://")):
                raise forms.ValidationError("Each image must be a site path (/…) or an https:// URL")
        return urls[:20]


DAYS = [("0", "Sun"), ("1", "Mon"), ("2", "Tue"), ("3", "Wed"), ("4", "Thu"), ("5", "Fri"), ("6", "Sat")]


class DaysField(forms.MultipleChoiceField):
    widget = forms.CheckboxSelectMultiple

    def __init__(self, *a, **kw):
        kw.setdefault("choices", DAYS)
        super().__init__(*a, **kw)

    def prepare_value(self, value):
        return value.split(",") if isinstance(value, str) else value

    def clean(self, value):
        return ",".join(sorted(super().clean(value)))


def resource_choices(blank="— All —", types=("TURF", "GAMING")):
    from apps.catalog.models import Facility, GamingSetup

    out = [("", blank)]
    if "TURF" in types:
        out += [(str(f.pk), f"Turf · {f.name}") for f in Facility.objects.filter(is_bookable=True)]
    if "GAMING" in types:
        out += [(str(s.pk), f"Gaming · {s.name}") for s in GamingSetup.objects.all()]
    return out
