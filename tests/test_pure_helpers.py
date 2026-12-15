import unittest
from datetime import date, datetime, timezone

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


if __name__ == "__main__":
    unittest.main()
