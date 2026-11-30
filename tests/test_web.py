import json
from datetime import timedelta

import pytest
from django.test import Client

from apps.accounts.models import ApiKey, User
from apps.bookings.engine import create_booking
from apps.bookings.models import Booking, Customer
from apps.catalog.models import Facility
from apps.core.services import get_setting
from apps.core.timeutil import local_to_utc, today
from apps.core.utils import sha256

from .conftest import CUSTOMER


def jpost(c, url, data, **kw):
    return c.post(url, json.dumps(data), content_type="application/json", HTTP_HOST="localhost", **kw)


@pytest.fixture
def client():
    return Client(HTTP_HOST="localhost")


@pytest.mark.django_db
class TestPublicApi:
    def test_full_guest_booking_and_lookup(self, client, turf, day, slot):
        r = client.get(f"/api/v1/availability?type=TURF&resourceId={turf.pk}&date={day}")
        assert r.status_code == 200 and r.json()["data"]["slots"]
        h = jpost(client, "/api/v1/holds", {"type": "TURF", "resourceId": str(turf.pk), "date": str(day), "slotStarts": [slot(600)]}).json()["data"]
        r = jpost(client, "/api/v1/bookings", {"type": "TURF", "resourceId": str(turf.pk), "date": str(day), "slotStarts": [slot(600)], "holdToken": h["holdToken"],
                                               "customer": CUSTOMER, "paymentMethod": "CASH"})
        assert r.status_code == 201, r.content
        d = r.json()["data"]
        page = client.get(f"/booking/{d['id']}/?access={d['access']}")
        assert page.status_code == 200 and d["code"].encode() in page.content
        assert client.get(f"/booking/{d['id']}/").status_code == 404  # no token, no access
        lk = jpost(client, "/api/v1/bookings/lookup", {"code": d["code"], "phone": "01711000001"})
        assert lk.status_code == 200
        assert jpost(client, "/api/v1/bookings/lookup", {"code": d["code"], "phone": "01799999999"}).status_code == 404

    def test_validation_errors_are_422_with_fields(self, client, turf, day, slot):
        r = jpost(client, "/api/v1/bookings", {"type": "TURF", "resourceId": str(turf.pk), "date": str(day), "slotStarts": [slot(600)], "customer": {"name": "A", "phone": "1"}, "paymentMethod": "CASH"})
        assert r.status_code == 422 and "name" in r.json()["error"]["details"]

    def test_disallowed_payment_method(self, client, turf, day, slot):
        r = jpost(client, "/api/v1/bookings", {"type": "TURF", "resourceId": str(turf.pk), "date": str(day), "slotStarts": [slot(600)], "customer": CUSTOMER, "paymentMethod": "GATEWAY"})
        assert r.status_code == 400

    def test_csrf_enforced_for_browser_sessions(self, turf, day, slot):
        c = Client(enforce_csrf_checks=True, HTTP_HOST="localhost")
        r = jpost(c, "/api/v1/holds", {"type": "TURF", "resourceId": str(turf.pk), "date": str(day), "slotStarts": [slot(600)]})
        assert r.status_code == 403

    def test_public_pages(self, client, turf, roles):
        for p in ["/", "/book/", "/gaming/", "/facilities/", "/pricing/", "/contact/", "/events/", "/gallery/", "/about/", "/developers/", "/sitemap.xml", "/robots.txt", "/login/", "/register/"]:
            assert client.get(p).status_code == 200, p


@pytest.mark.django_db
class TestAccounts:
    def test_register_links_guest_bookings_and_login(self, client, roles, turf, day, slot):
        b = create_booking(type_="TURF", rid=turf.pk, d=day, slot_starts=[slot(600)], customer=CUSTOMER, payment_method="CASH")
        r = client.post("/register/", {"name": "Test Player", "phone": "01711000001", "email": "", "password": "Str0ng-pass-99"})
        assert r.status_code == 302
        cust = Customer.objects.get(phone="+8801711000001")
        assert cust.user is not None
        assert client.get(f"/account/bookings/{b.pk}/").status_code == 200
        client.post("/logout/")
        assert client.post("/login/", {"identifier": "01711000001", "password": "Str0ng-pass-99"}).status_code == 302

    def test_lockout_after_failed_logins(self, client, staff):
        for _ in range(5):
            client.post("/login/", {"identifier": "staff@turf.test", "password": "wrong"})
        r = client.post("/login/", {"identifier": "staff@turf.test", "password": "pw12345678x"})
        assert r.status_code == 200 and b"Too many failed attempts" in r.content


@pytest.mark.django_db
class TestPanelPermissions:
    def test_anonymous_redirected_and_customer_404(self, client, roles):
        assert client.get("/panel/").status_code == 302
        cust_user = User.objects.create_user(phone="+8801711000077", password="Str0ng-pass-99", name="Cust")
        client.force_login(cust_user)
        assert client.get("/panel/").status_code == 404

    def test_manager_cannot_reach_credentials_settings_or_roles(self, client, roles):
        m = User.objects.create_user(email="m@turf.test", password="Str0ng-pass-99", role_key="manager", name="Mgr")
        client.force_login(m)
        assert client.get("/panel/bookings/").status_code == 200
        for p in ["/panel/integrations/", "/panel/settings/", "/panel/staff/", "/panel/c/webhooks/", "/panel/audit/"]:
            assert client.get(p).status_code == 404, p

    def test_cashier_cannot_cancel(self, client, roles, turf, day, slot):
        u = User.objects.create_user(email="c@turf.test", password="Str0ng-pass-99", role_key="cashier", name="Cash")
        b = create_booking(type_="TURF", rid=turf.pk, d=day, slot_starts=[slot(600)], customer=CUSTOMER, payment_method="CASH")
        client.force_login(u)
        client.post(f"/panel/bookings/{b.pk}/", {"action": "status", "to": "CANCELLED"})
        b.refresh_from_db()
        assert b.status == "PENDING"


@pytest.mark.django_db
class TestPanelActions:
    def test_status_payment_and_note(self, client, staff, turf, day, slot):
        b = create_booking(type_="TURF", rid=turf.pk, d=day, slot_starts=[slot(600)], customer=CUSTOMER, payment_method="CASH")
        client.force_login(staff)
        client.post(f"/panel/bookings/{b.pk}/", {"action": "payment", "amount": "600", "method": "CASH"})
        client.post(f"/panel/bookings/{b.pk}/", {"action": "note", "internal_note": "bibs x14"})
        b.refresh_from_db()
        assert (b.status, b.amount_paid, b.internal_note) == ("CONFIRMED", 600, "bibs x14")

    def test_crud_create_validate_and_soft_delete(self, client, staff, turf, day, slot):
        client.force_login(staff)
        r = client.post("/panel/c/facilities/new/", {"name": "New Pitch", "slug": "new-pitch", "kind": "TURF", "is_bookable": "on", "hourly_price": "1500", "open_minute": "06:00", "close_minute": "00:00",
                                                     "slot_minutes": "60", "min_slots": "1", "max_slots": "4", "advance_days": "30", "cancel_hours_before": "12", "deposit_percent": "30", "buffer_minutes": "0", "sort_order": "0", "is_active": "on"})
        assert r.status_code == 302, r.content[:500]
        f = Facility.objects.get(slug="new-pitch")
        assert (f.open_minute, f.close_minute) == (360, 1440)
        r = client.post("/panel/c/facilities/new/", {"name": "Bad", "slug": "bad", "kind": "TURF", "hourly_price": "1", "open_minute": "06:00", "close_minute": "22:00", "slot_minutes": "60", "min_slots": "5", "max_slots": "2",
                                                     "advance_days": "1", "cancel_hours_before": "1", "deposit_percent": "0", "buffer_minutes": "0", "sort_order": "0"})
        assert r.status_code == 200 and b"Min slots cannot exceed" in r.content
        create_booking(type_="TURF", rid=turf.pk, d=day, slot_starts=[slot(600)], customer=CUSTOMER, payment_method="CASH")
        client.post(f"/panel/c/facilities/{turf.pk}/delete/")
        turf.refresh_from_db()
        assert turf.is_active is False  # history → deactivated, not deleted

    def test_settings_save(self, client, staff):
        client.force_login(staff)
        client.post("/panel/settings/?tab=Booking", {"tab": "Booking", "booking.holdMinutes": "7", "booking.reminderHoursBefore": "3", "booking.refundPolicy": "x"})
        assert get_setting("booking.holdMinutes") == 7

    def test_staff_cannot_escalate_to_super_admin(self, client, staff):
        client.force_login(staff)
        client.post("/panel/staff/", {"action": "create", "name": "Eve", "email": "eve@turf.test", "role": "super_admin", "password": "Str0ng-pass-99"})
        assert not User.objects.filter(email="eve@turf.test").exists()


@pytest.mark.django_db
def test_api_key_scopes(client, staff, turf, day, slot):
    raw = "tzk_abcd1234_" + "x" * 30
    ApiKey.objects.create(name="k", prefix="abcd1234", key_hash=sha256(raw), scopes=["bookings.view"], created_by=staff)
    r = client.get("/api/v1/admin/bookings", HTTP_AUTHORIZATION=f"Bearer {raw}")
    assert r.status_code == 200
    b = create_booking(type_="TURF", rid=turf.pk, d=day, slot_starts=[slot(600)], customer=CUSTOMER, payment_method="CASH")
    r = jpost(client, f"/api/v1/admin/bookings/{b.pk}/status", {"to": "CANCELLED"}, HTTP_AUTHORIZATION=f"Bearer {raw}")
    assert r.status_code == 403  # key lacks bookings.cancel even though its creator is an admin
    assert client.get("/api/v1/admin/bookings", HTTP_AUTHORIZATION="Bearer tzk_abcd1234_wrongwrongwrongwrongwrong").status_code == 401


@pytest.mark.django_db
def test_cron_endpoint_requires_token(client, settings):
    settings.CRON_TOKEN = "t" * 32
    assert client.get("/internal/cron/").status_code == 403
    assert client.get("/internal/cron/", HTTP_X_CRON_TOKEN="wrong").status_code == 403
    r = client.get("/internal/cron/", HTTP_X_CRON_TOKEN="t" * 32)
    assert r.status_code == 200 and r.json()["ok"]
    assert client.get("/healthz").status_code == 200


def test_healthz_is_public_minimal_and_database_free(client):
    # No django_db mark: any database access here would fail the test.
    r = client.get("/healthz")
    assert r.status_code == 200 and r.content == b"OK" and not r.cookies
    # Uptime monitors commonly use HEAD.
    assert client.head("/healthz").status_code == 200


@pytest.mark.django_db
def test_change_own_password_persists(client, staff):
    client.force_login(staff)
    assert client.get("/account/password/").status_code == 200
    r = client.post("/account/password/", {"old_password": "wrong", "new_password1": "N3w-pass-turf!", "new_password2": "N3w-pass-turf!"})
    assert r.status_code == 200
    r = client.post("/account/password/", {"old_password": "pw12345678x", "new_password1": "N3w-pass-turf!", "new_password2": "N3w-pass-turf!"})
    assert r.status_code == 302 and r["Location"] == "/panel/"
    assert client.get("/panel/").status_code == 200  # still signed in
    client.post("/logout/")
    assert client.post("/login/", {"identifier": "staff@turf.test", "password": "N3w-pass-turf!"}).status_code == 302
    User.objects.get(pk=staff.pk).check_password("N3w-pass-turf!")


@pytest.mark.django_db
def test_seed_creates_admin_once_and_never_resets_password(roles, monkeypatch):
    from django.core.management import call_command

    monkeypatch.setenv("SEED_ADMIN_EMAIL", "Owner@Example.com")
    monkeypatch.setenv("SEED_ADMIN_PASSWORD", "Temp-pass-123!")
    call_command("seed")
    u = User.objects.get(email="owner@example.com")
    assert u.is_super and u.check_password("Temp-pass-123!")
    u.set_password("Changed-pass-456!")
    u.save()
    call_command("seed")  # redeploy
    assert User.objects.get(pk=u.pk).check_password("Changed-pass-456!")


@pytest.mark.django_db
def test_seed_promotes_registered_owner_once(roles, monkeypatch):
    from django.core.management import call_command

    u = User.objects.create_user(email="owner@example.com", phone="+8801711000055", password="Registered-pw-1!", name="Owner")
    assert u.role.key == "customer"
    monkeypatch.setenv("SEED_ADMIN_EMAIL", "owner@example.com")
    monkeypatch.setenv("SEED_ADMIN_PASSWORD", "Temp-pass-123!")
    call_command("seed")
    u.refresh_from_db()
    assert u.role.key == "super_admin" and u.check_password("Temp-pass-123!")
    u.set_password("Changed-pass-456!")
    u.save()
    call_command("seed")
    u.refresh_from_db()
    assert u.check_password("Changed-pass-456!")


@pytest.mark.django_db
def test_new_seed_password_value_resets_once(roles, monkeypatch):
    from django.core.management import call_command

    monkeypatch.setenv("SEED_ADMIN_EMAIL", "owner@example.com")
    monkeypatch.setenv("SEED_ADMIN_PASSWORD", "First-temp-1!")
    call_command("seed")
    u = User.objects.get(email="owner@example.com")
    u.failed_logins = 3
    u.save()
    monkeypatch.setenv("SEED_ADMIN_PASSWORD", "Second-temp-2!")
    call_command("seed")  # new temporary value → applied once, lockout cleared
    u.refresh_from_db()
    assert u.check_password("Second-temp-2!") and u.failed_logins == 0
    u.set_password("Mine-now-3!")
    u.save()
    call_command("seed")
    u.refresh_from_db()
    assert u.check_password("Mine-now-3!")
