import threading
from datetime import timedelta

import pytest
from django.db import connection

from apps.bookings.engine import change_status, create_booking, create_hold, customer_cancel, get_availability, reschedule
from apps.bookings.models import Booking, SlotOccupancy
from apps.bookings.payments import create_refund, record_payment
from apps.catalog.models import Coupon, Game, GameCategory, MaintenanceWindow, SpecialDate
from apps.cctv.services import create_request
from apps.core.errors import AppError
from apps.core.timeutil import local_to_utc, now, today
from apps.notifications.handlers import HANDLERS
from apps.notifications.models import NotificationLog
from apps.notifications.queue import run_due_jobs
from apps.notifications.services import notify

from .conftest import CUSTOMER


def book(turf, day, slots, **kw):
    return create_booking(type_="TURF", rid=turf.pk, d=day, slot_starts=slots, customer=kw.pop("customer", CUSTOMER), payment_method=kw.pop("payment_method", "CASH"), **kw)


@pytest.mark.django_db
class TestAvailability:
    def test_overnight_and_sessions(self, turf, sessions, day):
        a = get_availability("TURF", turf.pk, day)
        assert len(a["slots"]) == 20
        assert next(s for s in a["slots"] if s["startMinute"] == 1140)["sessionKey"] == "night"
        assert all(s["status"] == "AVAILABLE" for s in a["slots"])

    def test_maintenance_and_blackout(self, turf, day, slot):
        MaintenanceWindow.objects.create(resource_type="TURF", resource_id=str(turf.pk), starts_at=local_to_utc(day, 600), ends_at=local_to_utc(day, 720))
        a = get_availability("TURF", turf.pk, day)
        assert sum(s["status"] == "MAINTENANCE" for s in a["slots"]) == 2
        with pytest.raises(AppError, match="maintenance"):
            book(turf, day, [slot(600)])
        SpecialDate.objects.create(date=day, type="BLACKOUT", name="Eid closure")
        assert get_availability("TURF", turf.pk, day)["blackout"] == "Eid closure"


@pytest.mark.django_db
class TestDoubleBooking:
    def test_overlap_after_grid_change(self, turf, day, slot):
        book(turf, day, [slot(1140)])
        turf.open_minute = 390
        turf.save()
        with pytest.raises(AppError, match="just taken"):
            book(turf, day, [slot(1110)])

    def test_cross_midnight(self, turf, day, slot):
        b = book(turf, day, [slot(1380), slot(1440)])
        assert b.duration_minutes == 120 and b.ends_at == local_to_utc(day, 1500)

    def test_past_and_non_consecutive(self, turf, day, slot):
        yday = today() - timedelta(days=1)
        with pytest.raises(AppError, match="past"):
            book(turf, yday, [local_to_utc(yday, 600).isoformat()])
        with pytest.raises(AppError, match="consecutive"):
            book(turf, day, [slot(600), slot(720)])


@pytest.mark.django_db(transaction=True)
def test_concurrent_bookings_only_one_wins(turf, day, slot):
    results = []

    def attempt(phone):
        try:
            book(turf, day, [slot(1140), slot(1200)], customer={"name": "Racer", "phone": phone})
            results.append("ok")
        except AppError as e:
            results.append(e.code)
        except Exception as e:  # SQLite may report "database is locked" for losers; MySQL waits on the row lock
            results.append(type(e).__name__)
        finally:
            connection.close()

    threads = [threading.Thread(target=attempt, args=(f"0171100000{i}",)) for i in range(2, 6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert results.count("ok") == 1, results
    assert SlotOccupancy.objects.filter(kind="BOOKING").count() == 2


@pytest.mark.django_db
class TestHolds:
    def test_hold_blocks_others_and_converts(self, turf, day, slot):
        h = create_hold("TURF", turf.pk, day, [slot(900)])
        assert next(s for s in get_availability("TURF", turf.pk, day)["slots"] if s["startMinute"] == 900)["status"] == "PENDING"
        assert next(s for s in get_availability("TURF", turf.pk, day, h["holdToken"])["slots"] if s["startMinute"] == 900)["heldByMe"]
        with pytest.raises(AppError, match="just taken"):
            create_hold("TURF", turf.pk, day, [slot(900)])
        b = book(turf, day, [slot(900)], hold_token=h["holdToken"])
        assert b.status == "PENDING" and not SlotOccupancy.objects.filter(kind="HOLD").exists()

    def test_expired_hold_ignored(self, turf, day, slot):
        SlotOccupancy.objects.create(resource_key=f"TURF:{turf.pk}", starts_at=local_to_utc(day, 960), ends_at=local_to_utc(day, 1020), kind="HOLD", hold_token="x" * 24, expires_at=now() - timedelta(seconds=5))
        assert next(s for s in get_availability("TURF", turf.pk, day)["slots"] if s["startMinute"] == 960)["status"] == "AVAILABLE"
        assert book(turf, day, [slot(960)])


@pytest.mark.django_db
class TestLifecycle:
    def test_coupon_partial_payment_autoconfirm(self, turf, day, slot, staff):
        Coupon.objects.create(code="TEN", type="PERCENT", value=10)
        b = book(turf, day, [slot(600), slot(660)], payment_method="BKASH", coupon_code="ten")
        assert (b.subtotal, b.discount, b.total, b.deposit_required, b.status) == (4000, 400, 3600, 1080, "AWAITING_PAYMENT")
        record_payment(b.pk, 1080, "BKASH", staff, "TRX1")
        b.refresh_from_db()
        assert (b.status, b.payment_status, b.amount_paid) == ("CONFIRMED", "PARTIAL", 1080)
        with pytest.raises(AppError, match="exceeds"):
            record_payment(b.pk, 99999, "CASH", staff)

    def test_cancel_releases_and_refund(self, turf, day, slot, staff):
        b = book(turf, day, [slot(600)])
        record_payment(b.pk, 2000, "CASH", staff)
        change_status(b.pk, "CANCELLED", staff, "Rain")
        assert not SlotOccupancy.objects.filter(booking=b).exists()
        create_refund(b.pk, 2000, "CASH", staff, complete=True)
        b.refresh_from_db()
        assert (b.status, b.payment_status) == ("REFUNDED", "REFUNDED")
        assert book(turf, day, [slot(600)], customer={"name": "Other", "phone": "01711000009"})

    def test_customer_cancel_deadline_and_ownership(self, turf, day, slot):
        b = book(turf, day, [slot(600)])
        Booking.objects.filter(pk=b.pk).update(starts_at=now() + timedelta(hours=1))
        with pytest.raises(AppError, match="cancelled up to"):
            customer_cancel(b.pk, b.customer_id)
        with pytest.raises(AppError, match="not found"):
            customer_cancel(b.pk, 999999)

    def test_reschedule_frees_old_slots(self, turf, day, slot, staff):
        b = book(turf, day, [slot(600)])
        reschedule(b.pk, day, [slot(780)], actor=staff)
        a = get_availability("TURF", turf.pk, day)["slots"]
        assert next(s for s in a if s["startMinute"] == 600)["status"] == "AVAILABLE"
        assert next(s for s in a if s["startMinute"] == 780)["status"] == "PENDING"

    def test_invalid_transition(self, turf, day, slot):
        b = book(turf, day, [slot(600)])
        with pytest.raises(AppError, match="Cannot change status"):
            change_status(b.pk, "COMPLETED")


@pytest.mark.django_db
class TestGaming:
    def test_min_slots_and_price(self, gaming, day, slot):
        setup, game = gaming
        kw = dict(type_="GAMING", rid=setup.pk, d=day, customer=CUSTOMER, payment_method="CASH", game_id=game.pk)
        with pytest.raises(AppError, match="Minimum"):
            create_booking(slot_starts=[slot(720)], **kw)
        b = create_booking(slot_starts=[slot(720), slot(750)], **kw)
        assert (b.total, b.game_name, b.duration_minutes) == (300, "FC", 60)

    def test_game_not_on_setup(self, gaming, day, slot):
        setup, _ = gaming
        other = Game.objects.create(slug="vr", name="VR", category=GameCategory.objects.first(), platform="VR")
        with pytest.raises(AppError, match="not available"):
            create_booking(type_="GAMING", rid=setup.pk, d=day, slot_starts=[slot(720), slot(750)], customer=CUSTOMER, payment_method="CASH", game_id=other.pk)


@pytest.mark.django_db
def test_sms_is_idempotent_and_skipped_without_provider(turf, day, slot, sms_template):
    b = book(turf, day, [slot(600)])
    notify("booking.received", booking=b)
    notify("booking.received", booking=b)
    assert NotificationLog.objects.filter(ref_id=str(b.pk), event="booking.received").count() == 1
    run_due_jobs(HANDLERS)
    assert NotificationLog.objects.get(ref_id=str(b.pk), event="booking.received").status == "SKIPPED"


@pytest.mark.django_db
def test_footage_requires_owner_and_finished_match(turf, day, slot):
    b = book(turf, day, [slot(600)])
    with pytest.raises(AppError, match="not found"):
        create_request(b, 999999)
    with pytest.raises(AppError, match="after your match"):
        create_request(b, b.customer_id)
