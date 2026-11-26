from datetime import timedelta

import pytest

from apps.accounts.models import AccessPermission, Role, User
from apps.accounts.permissions import DEFAULT_ROLES, PERMISSIONS
from apps.catalog.models import Facility, Game, GameCategory, GamingSetup, SessionCategory
from apps.core.timeutil import local_to_utc, today
from apps.notifications.models import NotificationTemplate


@pytest.fixture
def roles(db):
    for k, (g, l) in PERMISSIONS.items():
        AccessPermission.objects.get_or_create(key=k, defaults={"group": g, "label": l})
    for key, name, desc, perms in DEFAULT_ROLES:
        r, _ = Role.objects.get_or_create(key=key, defaults={"name": name})
        r.permissions.set(AccessPermission.objects.filter(key__in=perms))


@pytest.fixture
def staff(roles):
    return User.objects.create_user(email="staff@turf.test", password="pw12345678x", role_key="admin", name="Staff")


@pytest.fixture
def turf(db):
    return Facility.objects.create(slug="t", name="Test Turf", kind="TURF", is_bookable=True, hourly_price=2000, open_minute=360, close_minute=120,
                                   slot_minutes=60, max_slots=4, deposit_percent=30, cancel_hours_before=12)


@pytest.fixture
def gaming(db):
    cat = GameCategory.objects.create(slug="ps", name="PS")
    setup = GamingSetup.objects.create(slug="ps5", name="PS5 01", platform_type="PS5", hourly_price=300, slot_minutes=30, min_slots=2, max_slots=6, open_minute=600, close_minute=1440)
    game = Game.objects.create(slug="fc", name="FC", category=cat, platform="PS5")
    game.setups.add(setup)
    return setup, game


@pytest.fixture
def sessions(db):
    SessionCategory.objects.create(key="night", name="Night", start_minute=1080, end_minute=1440)


@pytest.fixture
def day():
    return today() + timedelta(days=3)


@pytest.fixture
def slot(day):
    return lambda minute: local_to_utc(day, minute).isoformat()


@pytest.fixture
def sms_template(db):
    NotificationTemplate.objects.create(event="booking.received", channel="SMS", body="Hi {{customer_name}} {{booking_id}}")


CUSTOMER = {"name": "Test Player", "phone": "01711000001"}
