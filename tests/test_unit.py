from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace as NS

import pytest

from apps.bookings.slots import ResourceConfig, classify_session, effective_close, evaluate_coupon, generate_grid, in_minute_range, price_slot, validate_selection
from apps.bookings.status import can_transition
from apps.cctv.hikvision import isapi_time, narrow_uri, search_xml, xml_blocks, xml_tag
from apps.cctv.services import footage_window
from apps.core.errors import AppError
from apps.core.timeutil import fmt_date, fmt_minute, local_date_of, local_minute_of, local_to_utc
from apps.core.utils import csv_safe, fmt_bdt, normalize_bd_phone, redact, redact_url, sign_token, verify_token
from apps.integrations.maps import directions_url, embed_url
from apps.integrations.sms import parse_response
from apps.notifications.services import render

UTC = timezone.utc


def cfg(**kw):
    base = dict(type="TURF", id="1", name="T", base_price=2000, open_minute=360, close_minute=120, slot_minutes=60, buffer_minutes=0, min_slots=1, max_slots=4,
                advance_days=30, cancel_hours_before=12, deposit_percent=30, is_active=True, under_maintenance=False)
    base.update(kw)
    return ResourceConfig(**base)


class TestTime:
    def test_dhaka_offset(self):
        assert local_to_utc(date(2026, 12, 1), 360) == datetime(2026, 12, 1, 0, 0, tzinfo=UTC)
        t = datetime(2026, 12, 1, 18, 30, tzinfo=UTC)
        assert local_date_of(t) == date(2026, 12, 2) and local_minute_of(t) == 30

    def test_formats(self):
        assert fmt_date(date(2026, 3, 5)) == "05 Mar 2026"
        assert fmt_minute(0) == "12:00 AM" and fmt_minute(750) == "12:30 PM" and fmt_minute(1440 + 90) == "1:30 AM"


class TestMoneyPhone:
    def test_bdt_grouping(self):
        assert fmt_bdt(123456) == "৳1,23,456" and fmt_bdt(999) == "৳999" and fmt_bdt(-1500) == "-৳1,500"

    def test_phone(self):
        assert normalize_bd_phone("01712-345678") == "+8801712345678"
        assert normalize_bd_phone("+880 1712 345678") == "+8801712345678"
        assert normalize_bd_phone("01212345678") is None and normalize_bd_phone("12345") is None


class TestSecurity:
    def test_tokens(self):
        t = sign_token({"f": 1}, 60)
        assert verify_token(t)["f"] == 1
        assert verify_token(t[:-2] + "xx") is None
        assert verify_token(sign_token({"f": 1}, -5)) is None

    def test_redaction(self):
        assert redact({"api_key": "k", "n": {"password": "p", "ok": 1}}) == {"api_key": "[REDACTED]", "n": {"password": "[REDACTED]", "ok": 1}}
        assert "api_key=REDACTED" in redact_url("https://x.test/a?api_key=secret&n=1")
        assert csv_safe("=HYPERLINK(1)") == "'=HYPERLINK(1)"


class TestSlots:
    def test_overnight_grid(self):
        assert effective_close(360, 120) == 1560
        grid = generate_grid(cfg(), date(2026, 12, 1))
        assert len(grid) == 20
        assert local_date_of(grid[-1].starts_at) == date(2026, 12, 2) and local_minute_of(grid[-1].starts_at) == 60

    def test_buffer(self):
        g = generate_grid(cfg(open_minute=420, close_minute=1380, slot_minutes=90, buffer_minutes=15), date(2026, 12, 1))
        assert g[1].start_minute - g[0].start_minute == 105

    def test_sessions_wrap(self):
        ss = [NS(key="night", start_minute=1080, end_minute=1440, sort_order=1), NS(key="midnight", start_minute=0, end_minute=360, sort_order=2)]
        assert classify_session(1500, ss).key == "midnight" and classify_session(1100, ss).key == "night"
        assert in_minute_range(30, 1320, 120) and not in_minute_range(200, 1320, 120)

    def test_selection(self):
        grid = generate_grid(cfg(), date(2026, 12, 1))
        iso = lambda i: grid[i].starts_at.isoformat()  # noqa: E731
        assert validate_selection(grid, [iso(0), iso(2)], cfg())[1] == "Selected slots must be consecutive"
        assert validate_selection(grid, [iso(2), iso(1)], cfg())[1] is None
        assert "Maximum" in validate_selection(grid, [iso(0), iso(1), iso(2)], cfg(max_slots=2))[1]


def rule(**kw):
    base = dict(pk=1, label="PEAK", resource_id="", days_of_week="0,1,2,3,4,5,6", start_minute=1080, end_minute=1380, date_from=None, date_to=None, price_per_hour=3000, priority=10)
    base.update(kw)
    return NS(**base)


class TestPricing:
    def test_base_when_no_rule(self):
        assert price_slot(local_to_utc(date(2026, 12, 1), 600), 60, 2000, [rule()])[1] == 2000

    def test_priority_and_prorate(self):
        per, amount, _, rid = price_slot(local_to_utc(date(2026, 12, 1), 1140), 90, 2000, [rule(), rule(pk=9, price_per_hour=3500, priority=20)])
        assert (per, amount, rid) == (3500, 5250, 9)

    def test_specific_wins_tie_and_holiday(self):
        sp = [NS(type="HOLIDAY", price_multiplier_pct=150)]
        per, _, label, rid = price_slot(local_to_utc(date(2026, 12, 1), 1140), 60, 2000, [rule(pk=1), rule(pk=2, resource_id="7", price_per_hour=2800)], sp)
        assert (rid, per, label) == (2, 4200, "HOLIDAY")

    def test_weekdays(self):
        r = rule(days_of_week="5,6", start_minute=0, end_minute=1440, price_per_hour=9999)  # 2026-12-04 is a Friday
        assert price_slot(local_to_utc(date(2026, 12, 4), 600), 60, 100, [r])[0] == 9999
        assert price_slot(local_to_utc(date(2026, 12, 3), 600), 60, 100, [r])[0] == 100


class TestCoupons:
    base = dict(is_active=True, valid_from=None, valid_to=None, usage_limit=None, used_count=0, applies_to="ALL", resource_ids=[], customer_tag="", min_amount=0, type="PERCENT", value=10, max_discount=300)

    def c(self, **kw):
        return NS(**{**self.base, **kw})

    def test_cap(self):
        assert evaluate_coupon(self.c(), 5000, "TURF", "1") == (300, None)

    def test_rules(self):
        assert evaluate_coupon(self.c(min_amount=6000), 5000, "TURF", "1")[1]
        assert evaluate_coupon(self.c(applies_to="GAMING"), 5000, "TURF", "1")[1]
        assert evaluate_coupon(self.c(usage_limit=1, used_count=1), 5000, "TURF", "1")[1]
        assert evaluate_coupon(self.c(customer_tag="VIP"), 5000, "TURF", "1")[1]
        assert evaluate_coupon(self.c(customer_tag="VIP"), 5000, "TURF", "1", ["VIP"]) == (300, None)
        assert evaluate_coupon(self.c(type="FIXED", value=9000, max_discount=None), 5000, "TURF", "1") == (5000, None)


def test_transitions():
    assert can_transition("PENDING", "CONFIRMED") and can_transition("CHECKED_IN", "COMPLETED")
    assert not can_transition("COMPLETED", "PENDING") and not can_transition("REFUNDED", "CONFIRMED")


def test_template_render():
    assert render("Hi {{customer_name}}, {{ booking_id }} {{nope}}!", {"customer_name": "Rafi", "booking_id": "TF-1"}) == "Hi Rafi, TF-1 !"


def test_bulksmsbd_only_trusts_configured_codes():
    assert parse_response('{"response_code":202,"message_id":77}', ["202"]).ok
    r = parse_response('{"response_code":1007,"error_message":"Balance Insufficient"}', ["202"])
    assert not r.ok and not r.retryable
    assert not parse_response("202", []).ok


def test_isapi_helpers():
    x = '<DeviceInfo xmlns="http://www.hikvision.com/ver20/XMLSchema"><model>DS-7608NI</model></DeviceInfo>'
    assert xml_tag(x, "model") == "DS-7608NI"
    assert xml_blocks("<a><searchMatchItem>1</searchMatchItem><searchMatchItem>2</searchMatchItem></a>", "searchMatchItem") == ["1", "2"]
    body = search_xml(101, datetime(2026, 12, 1, 12, tzinfo=UTC), datetime(2026, 12, 1, 13, tzinfo=UTC), "local")
    assert "<trackID>101</trackID>" in body and "<startTime>2026-12-01T18:00:00Z</startTime>" in body
    assert isapi_time(datetime(2026, 12, 1, 12, tzinfo=UTC), "utc") == "2026-12-01T12:00:00Z"
    assert "starttime=20261201T180000Z" in narrow_uri("rtsp://x/?starttime=1&endtime=2", datetime(2026, 12, 1, 12, tzinfo=UTC), datetime(2026, 12, 1, 13, tzinfo=UTC), "local")


def test_maps_keyless_directions():
    assert directions_url(23.8, 90.4) == "https://www.google.com/maps/dir/?api=1&destination=23.8%2C90.4&travelmode=driving"
    assert "output=embed" in embed_url(address="Uttara")


class TestFootageWindow:
    b = NS(starts_at=datetime(2026, 12, 1, 12, tzinfo=UTC), ends_at=datetime(2026, 12, 1, 14, tzinfo=UTC))

    def test_buffers_and_halves(self):
        assert footage_window(self.b, "FULL", 5, 10) == (datetime(2026, 12, 1, 11, 55, tzinfo=UTC), datetime(2026, 12, 1, 14, 10, tzinfo=UTC))
        assert footage_window(self.b, "SECOND_HALF", 5, 5)[0] == datetime(2026, 12, 1, 13, tzinfo=UTC)

    def test_custom_outside_booking_refused(self):
        with pytest.raises(AppError, match="within your booked time"):
            footage_window(self.b, "CUSTOM", 5, 5, datetime(2026, 12, 1, 10, tzinfo=UTC), datetime(2026, 12, 1, 12, 30, tzinfo=UTC))
        with pytest.raises(AppError, match="after start"):
            footage_window(self.b, "CUSTOM", 0, 0, datetime(2026, 12, 1, 13, tzinfo=UTC), datetime(2026, 12, 1, 12, 30, tzinfo=UTC))
