import unittest
from datetime import date, datetime, timezone
from types import SimpleNamespace as NS

from apps.bookings.slots import ResourceConfig, generate_grid, price_slot, validate_selection
from apps.bookings.status import BOOKING_STATUSES, STATUS_LABEL, TRANSITIONS, can_transition
from apps.core.errors import AppError, bad_request, conflict, forbidden, not_found
from apps.core.timeutil import (
    fmt_date,
    fmt_duration,
    fmt_minute,
    hhmm,
    local_date_of,
    local_minute_of,
    local_to_utc,
    parse_hhmm,
    safe_date,
    to_local,
    weekday_sun0,
)

UTC = timezone.utc


class TimeUtilTests(unittest.TestCase):
    def test_to_local_treats_naive_datetime_as_utc(self):
        naive = datetime(2026, 12, 1, 18, 30)
        aware = datetime(2026, 12, 1, 18, 30, tzinfo=UTC)
        self.assertEqual(to_local(naive), to_local(aware))
        self.assertEqual(local_date_of(naive), date(2026, 12, 2))
        self.assertEqual(local_minute_of(naive), 30)

    def test_parse_hhmm_validates_format_and_bounds(self):
        self.assertEqual(parse_hhmm("00:00"), 0)
        self.assertEqual(parse_hhmm("18:30"), 1110)
        self.assertEqual(parse_hhmm("24:00"), 1440)
        for bad in ("25:00", "12:60", "24:01", "-1:00", "12", "ab:cd", ""):
            with self.assertRaises(ValueError):
                parse_hhmm(bad)

    def test_fmt_duration_clamps_negative_values(self):
        self.assertEqual(fmt_duration(-30), "0 min")
        self.assertEqual(fmt_duration(45), "45 min")
        self.assertEqual(fmt_duration(90), "1 hr 30 min")
        self.assertEqual(fmt_duration(120), "2 hr")

    def test_misc_formatters_and_dates(self):
        self.assertEqual(local_to_utc("2026-12-01", 360), datetime(2026, 12, 1, 0, 0, tzinfo=UTC))
        self.assertIsNone(safe_date("bad-date"))
        self.assertEqual(safe_date("2026-12-01"), date(2026, 12, 1))
        self.assertEqual(weekday_sun0(date(2026, 12, 6)), 0)
        self.assertEqual(fmt_date(None), "—")
        self.assertEqual(fmt_minute(1440), "12:00 AM")
        self.assertEqual(hhmm(1530), "01:30")


class SlotsValidationTests(unittest.TestCase):
    def _cfg(self, **kw):
        base = dict(
            type="TURF", id="1", name="Turf A", base_price=2000, open_minute=360, close_minute=120,
            slot_minutes=60, buffer_minutes=0, min_slots=1, max_slots=4, advance_days=30,
            cancel_hours_before=12, deposit_percent=30, is_active=True, under_maintenance=False,
        )
        base.update(kw)
        return ResourceConfig(**base)

    def test_validate_selection_rejects_duplicates_naive_and_non_strings(self):
        cfg = self._cfg()
        grid = generate_grid(cfg, date(2026, 12, 1))
        first = grid[0].starts_at.isoformat()
        self.assertEqual(validate_selection(grid, [first, first], cfg)[1], "Duplicate time slots selected")
        self.assertEqual(validate_selection(grid, ["2026-12-01T00:00:00"], cfg)[1], "Invalid slot")
        self.assertEqual(validate_selection(grid, [None], cfg)[1], "Invalid slot")

    def test_price_slot_ignores_corrupt_days_of_week(self):
        bad_rule = NS(
            pk=1, label="PEAK", resource_id="", days_of_week="sun,mon",
            start_minute=0, end_minute=1440, date_from=None, date_to=None, price_per_hour=5000, priority=10,
        )
        per_hour, amount, label, rid = price_slot(datetime(2026, 12, 1, 12, 0, tzinfo=UTC), 60, 2000, [bad_rule])
        self.assertEqual((per_hour, amount, label, rid), (2000, 2000, "STANDARD", None))


class StatusAndErrorsTests(unittest.TestCase):
    def test_status_transition_table_completeness(self):
        self.assertEqual(set(BOOKING_STATUSES), set(STATUS_LABEL.keys()))
        self.assertEqual(set(BOOKING_STATUSES), set(TRANSITIONS.keys()))
        for targets in TRANSITIONS.values():
            for target in targets:
                self.assertIn(target, BOOKING_STATUSES)
        self.assertTrue(can_transition("AWAITING_PAYMENT", "CONFIRMED"))
        self.assertFalse(can_transition("REFUNDED", "PENDING"))
        self.assertFalse(can_transition("UNKNOWN", "CONFIRMED"))

    def test_app_error_helpers(self):
        self.assertEqual((not_found("Booking").status, not_found("Booking").code), (404, "NOT_FOUND"))
        self.assertEqual((forbidden().status, forbidden().code), (403, "FORBIDDEN"))
        e = bad_request("Bad", {"field": ["Required"]})
        self.assertIsInstance(e, AppError)
        self.assertEqual((e.status, e.code, e.details), (400, "BAD_REQUEST", {"field": ["Required"]}))
        self.assertEqual((conflict("Taken").status, conflict("Taken").code), (409, "CONFLICT"))


if __name__ == "__main__":
    unittest.main()
