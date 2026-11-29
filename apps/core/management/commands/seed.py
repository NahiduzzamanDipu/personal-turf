"""python manage.py seed — roles/permissions, first super admin (from env), and demo venue content.
Safe to re-run: roles and admin are ensured; content is only created on an empty database."""
import os
from datetime import timedelta

from django.contrib.auth.hashers import check_password, make_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import AccessPermission, Role, User
from apps.accounts.permissions import DEFAULT_ROLES, PERMISSIONS
from apps.catalog.models import (Coupon, Event, Facility, Faq, GalleryItem, Game, GameCategory, GamingEquipment, GamingSetup, Offer, Package,
                                 PriceRule, Review, SessionCategory)
from apps.core.models import Setting
from apps.core.timeutil import now
from apps.integrations.registry import ensure_rows
from apps.notifications.models import NotificationTemplate

SMS = {
    "booking.received": "Hi {{customer_name}}, we received booking {{booking_id}} for {{turf_name}}{{gaming_setup}} on {{date}}, {{start_time}}-{{end_time}}. Total {{price}}. We'll confirm shortly. -{{business_name}}",
    "booking.confirmed": "Confirmed! {{booking_id}} · {{turf_name}}{{gaming_setup}} · {{date}} {{start_time}}-{{end_time}}. Due: {{due_amount}}. {{venue_address}} -{{business_name}}",
    "booking.rejected": "Sorry {{customer_name}}, booking {{booking_id}} could not be accepted. Call {{contact_number}} for help. -{{business_name}}",
    "booking.cancelled": "Booking {{booking_id}} on {{date}} {{start_time}} has been cancelled. -{{business_name}}",
    "booking.rescheduled": "Booking {{booking_id}} moved to {{date}}, {{start_time}}-{{end_time}}. -{{business_name}}",
    "booking.reminder": "Reminder: {{turf_name}} today at {{start_time}} ({{booking_id}}). See you on the pitch! -{{business_name}}",
    "payment.received": "Payment received for {{booking_id}}. Paid {{paid_amount}}. Thank you! -{{business_name}}",
    "payment.partial": "We received {{paid_amount}} for {{booking_id}}. Remaining due: {{due_amount}}. -{{business_name}}",
    "payment.reminder": "Advance payment pending for {{booking_id}} ({{due_amount}} due). Please pay to keep your slot. -{{business_name}}",
    "refund.completed": "Refund processed for {{booking_id}}. -{{business_name}}",
    "gaming.confirmed": "Game on! {{booking_id}} · {{gaming_setup}} {{game_name}} · {{date}} {{start_time}}-{{end_time}}. -{{business_name}}",
    "gaming.reminder": "Your gaming session on {{gaming_setup}} starts at {{start_time}} today ({{booking_id}}). -{{business_name}}",
    "event.registered": "Hi {{customer_name}}, you're registered for {{extra}} on {{date}}. -{{business_name}}",
    "footage.received": "We got your footage request for {{booking_id}}. We'll SMS you when it's ready. -{{business_name}}",
    "footage.ready": "Your match video for {{booking_id}} is ready: {{link}} (link expires soon) -{{business_name}}",
    "footage.rejected": "Your footage request for {{booking_id}} could not be fulfilled. {{extra}} -{{business_name}}",
    "admin.new_booking": "New booking {{booking_id}}: {{customer_name}} · {{turf_name}}{{gaming_setup}} · {{date}} {{start_time}} · {{price}}",
    "admin.alert": "[{{business_name}}] {{extra}}",
    "promo.offer": "{{extra}} -{{business_name}} (Reply STOP to opt out)",
}


class Command(BaseCommand):
    help = "Seed roles, permissions, the first super admin and demo content."

    @transaction.atomic
    def handle(self, *args, **opts):
        for key, (group, label) in PERMISSIONS.items():
            AccessPermission.objects.update_or_create(key=key, defaults={"group": group, "label": label})
        for key, name, desc, perms in DEFAULT_ROLES:
            role, created = Role.objects.get_or_create(key=key, defaults={"name": name, "description": desc, "is_system": True})
            if created or not role.permissions.exists():
                role.permissions.set(AccessPermission.objects.filter(key__in=perms))

        email = (os.environ.get("SEED_ADMIN_EMAIL") or "admin@turf.test").strip().lower()
        pw = os.environ.get("SEED_ADMIN_PASSWORD")
        self._ensure_admin(email, pw)
        mpw = os.environ.get("SEED_MANAGER_PASSWORD")
        if mpw and not User.objects.filter(email="manager@turf.test").exists():
            User.objects.create_user(email="manager@turf.test", password=mpw, role_key="manager", name="Floor Manager")
        ensure_rows()

        if Facility.objects.exists():
            self.stdout.write("Content already present — roles and admin ensured.")
            return
        self._content()
        self.stdout.write(self.style.SUCCESS("Seed complete."))

    def _ensure_admin(self, email, pw):
        """Create / promote the owner account and apply SEED_ADMIN_PASSWORD only when that value
        changes. A password changed inside the app is never overwritten by later deploys; to reset
        it, put a new temporary password in SEED_ADMIN_PASSWORD and redeploy."""
        user = User.objects.select_related("role").filter(email=email).first()
        if user is None:
            if not pw:
                raise CommandError("Set SEED_ADMIN_PASSWORD before seeding")
            user = User.objects.create_superuser(email=email, password=pw)
            self.stdout.write(f"Created super admin {email}")
        elif user.role.key != "super_admin":
            user.role = Role.objects.get(key="super_admin")
            user.is_active = True
            user.save(update_fields=["role", "is_active"])
            self.stdout.write(f"Promoted {email} to super admin")
        if not pw:
            return
        marker = Setting.objects.filter(key="seed.adminPassword").first()
        applied = marker.value if marker else {}
        if applied.get("email") == email and applied.get("hash") and check_password(pw, applied["hash"]):
            return  # this temporary password was already applied once
        user.set_password(pw)
        user.failed_logins, user.locked_until = 0, None
        user.save(update_fields=["password", "failed_logins", "locked_until"])
        Setting.objects.update_or_create(key="seed.adminPassword", defaults={"value": {"email": email, "hash": make_password(pw)}})
        self.stdout.write(f"Applied temporary password from SEED_ADMIN_PASSWORD to {email}")

    def _content(self):
        for i, (key, name, bn, s, e) in enumerate([("morning", "Morning", "সকাল", 360, 720), ("evening", "Evening", "বিকেল", 720, 1080), ("night", "Night", "রাত", 1080, 1440), ("midnight", "Midnight", "মধ্যরাত", 0, 360)]):
            SessionCategory.objects.create(key=key, name=name, name_bn=bn, start_minute=s, end_minute=e, sort_order=i)

        main = Facility.objects.create(slug="arena-main", name="Arena Main Turf", kind="TURF", is_bookable=True, sort_order=1,
                                       description="Our flagship 7-a-side pitch with FIFA-grade artificial grass, shock-pad underlay and full LED floodlighting.",
                                       sport_types="Football,Cricket", dimensions="180 ft × 90 ft", surface="50 mm FIFA Quality artificial grass", capacity=14,
                                       images=["/static/media/turf-night.svg"], hourly_price=2500, open_minute=360, close_minute=120, slot_minutes=60, max_slots=4, deposit_percent=30, cancel_hours_before=12)
        five = Facility.objects.create(slug="arena-five", name="Five-a-side Cage", kind="TURF", is_bookable=True, sort_order=2,
                                       description="Enclosed 5-a-side cage with rebound netting — fast, high-tempo games.", sport_types="Football,Futsal",
                                       dimensions="120 ft × 60 ft", surface="40 mm artificial grass", capacity=10, images=["/static/media/turf-day.svg"],
                                       hourly_price=1800, open_minute=360, close_minute=1440, max_slots=3, deposit_percent=30, cancel_hours_before=6)
        Facility.objects.create(slug="box-cricket", name="Box Cricket Lane", kind="COURT", is_bookable=True, sort_order=3, description="Netted box-cricket lane with bowling machine on request.",
                                sport_types="Cricket", dimensions="90 ft × 40 ft", surface="Artificial turf", capacity=12, images=["/static/media/turf-day.svg"],
                                hourly_price=1500, open_minute=420, close_minute=1380, slot_minutes=90, buffer_minutes=15, max_slots=2, deposit_percent=20)
        for slug, name, kind, desc, icon in [
            ("gaming-zone", "Gaming Zone", "GAMING_ZONE", "PS5 stations, racing simulators, VR and gaming PCs.", "gamepad"),
            ("waiting-lounge", "Players' Lounge", "AMENITY", "Air-conditioned lounge with live match screens and refreshments.", "sofa"),
            ("parking", "Secure Parking", "AMENITY", "Parking for 20 cars and 40 bikes with CCTV coverage.", "car"),
            ("washrooms", "Washrooms & Showers", "AMENITY", "Separate clean washrooms with hot showers.", "shower"),
            ("lockers", "Lockers & Changing Rooms", "AMENITY", "Digital-lock lockers and changing rooms.", "lock"),
            ("first-aid", "First Aid", "AMENITY", "Trained staff and first-aid kit on site at all times.", "cross"),
        ]:
            Facility.objects.create(slug=slug, name=name, kind=kind, description=desc, icon=icon)

        for r in [
            dict(name="Peak evenings", label="PEAK", resource_type="TURF", start_minute=1080, end_minute=1380, price_per_hour=3200, priority=10, resource_id=str(main.pk)),
            dict(name="Peak evenings", label="PEAK", resource_type="TURF", start_minute=1080, end_minute=1380, price_per_hour=2300, priority=10, resource_id=str(five.pk)),
            dict(name="Weekend (Fri–Sat)", label="WEEKEND", resource_type="TURF", days_of_week="5,6", price_per_hour=3000, priority=5, resource_id=str(main.pk)),
            dict(name="Early-bird off-peak", label="OFF_PEAK", resource_type="TURF", days_of_week="0,1,2,3,4", start_minute=360, end_minute=600, price_per_hour=1800, priority=8, resource_id=str(main.pk)),
            dict(name="Midnight", label="OFF_PEAK", resource_type="TURF", start_minute=0, end_minute=360, price_per_hour=2000, priority=8),
        ]:
            PriceRule.objects.create(**r)

        cats = {slug: GameCategory.objects.create(slug=slug, name=name, sort_order=i) for i, (slug, name) in enumerate([("playstation", "PlayStation"), ("racing", "Racing Simulator"), ("pc", "PC Gaming"), ("vr", "VR Gaming")])}
        setups = {}
        for i, s in enumerate([
            dict(slug="ps5-01", name="PS5 Station 01", platform_type="PS5", display='65" 4K HDR TV', controllers=4, hourly_price=300, accessories="DualSense ×4, Pulse 3D headset"),
            dict(slug="ps5-02", name="PS5 Station 02", platform_type="PS5", display='55" 4K TV', controllers=2, hourly_price=250, accessories="DualSense ×2"),
            dict(slug="ps5-03", name="PS5 Station 03", platform_type="PS5", display='55" 4K TV', controllers=2, hourly_price=250, accessories="DualSense ×2"),
            dict(slug="sim-01", name="Racing Simulator 01", platform_type="RACING_SIM", display='Triple 32" curved', controllers=1, hourly_price=600, accessories="Direct-drive wheel, load-cell pedals, bucket seat"),
            dict(slug="pc-01", name="Gaming PC 01", platform_type="PC", display='27" 240 Hz', controllers=1, hourly_price=200, accessories="Mechanical keyboard, mouse, headset"),
            dict(slug="vr-01", name="VR Bay 01", platform_type="VR", display="Meta Quest 3", controllers=2, hourly_price=500, accessories="Play area 3 × 3 m"),
        ]):
            setups[s["slug"]] = GamingSetup.objects.create(**s, sort_order=i, images=["/static/media/gaming.svg"], open_minute=600, close_minute=1440, slot_minutes=30, min_slots=2, max_slots=8, advance_days=14, cancel_hours_before=2, deposit_percent=0)
        for g in [
            dict(slug="ea-fc", name="EA SPORTS FC", cat="playstation", platform="PS5", min_players=1, max_players=4, on=["ps5-01", "ps5-02", "ps5-03"], description="The world's game. Quick matches, tournaments and co-op."),
            dict(slug="tekken-8", name="Tekken 8", cat="playstation", platform="PS5", min_players=1, max_players=2, on=["ps5-01", "ps5-02"], description="Head-to-head fighting.", age_rating="13+"),
            dict(slug="gt7", name="Gran Turismo 7", cat="racing", platform="PS5 + Rig", min_players=1, max_players=1, on=["sim-01"], description="Real-driving simulator on a direct-drive rig.", hourly_rate=700),
            dict(slug="valorant", name="Valorant", cat="pc", platform="PC", min_players=1, max_players=1, on=["pc-01"], description="Tactical 5v5 shooter.", age_rating="16+"),
            dict(slug="beat-saber", name="Beat Saber", cat="vr", platform="Meta Quest 3", min_players=1, max_players=1, on=["vr-01"], description="Rhythm game — slash the beats.", requirements="Minimum age 10."),
        ]:
            on, cat = g.pop("on"), g.pop("cat")
            game = Game.objects.create(category=cats[cat], cover_url="/static/media/gaming.svg", **g)
            game.setups.set([setups[x] for x in on])
        for i, s in enumerate(["ps5-01", "ps5-02", "ps5-03"]):
            for n in (1, 2):
                GamingEquipment.objects.create(name=f"DualSense controller {i * 2 + n}", type="CONTROLLER", setup=setups[s])

        Coupon.objects.create(code="WELCOME10", description="10% off your first booking", type="PERCENT", value=10, max_discount=500, per_customer_limit=1)
        Coupon.objects.create(code="MORNING300", description="৳300 off turf bookings over ৳2000", type="FIXED", value=300, min_amount=2000, applies_to="TURF")
        Coupon.objects.create(code="VIPGAME", description="20% off gaming for VIP members", type="PERCENT", value=20, applies_to="GAMING", customer_tag="VIP")
        Offer.objects.create(title="Early-bird football", description="Weekday mornings from ৳1,800/hr on the Main Turf.", badge="Off-peak")
        Offer.objects.create(title="First booking? 10% off", description="Use code WELCOME10 at checkout.", badge="New players", coupon_code="WELCOME10")
        Package.objects.create(name="Team Season Pass", type="TURF", description="10 hours on any turf, valid for 60 days", hours=10, price=22000, validity_days=60, sort_order=1)
        Package.objects.create(name="Gamer 5-Pack", type="GAMING", description="5 hours on any PS5 station", hours=5, price=1100, validity_days=30, sort_order=2)
        Package.objects.create(name="Match + Chill Bundle", type="BUNDLE", description="1 hr turf + 1 hr PS5 for the squad", hours=2, price=2900, validity_days=14, sort_order=3)

        start = (now() + timedelta(days=10)).replace(hour=10, minute=0, second=0, microsecond=0)
        Event.objects.create(slug="winter-7s-cup", title="Winter 7s Cup", type="FOOTBALL_TOURNAMENT", description="Sixteen teams, one night, floodlit knockout football.", starts_at=start, ends_at=start + timedelta(hours=8),
                             registration_deadline=start - timedelta(days=2), fee=6000, participant_limit=16, team_based=True, team_size=9, rules="7-a-side, rolling subs, 2 × 12 min.",
                             prizes="Champions ৳50,000 · Runners-up ৳20,000", status="OPEN", cover_url="/static/media/turf-night.svg")
        s2 = start + timedelta(days=7)
        Event.objects.create(slug="fc-showdown", title="FC Showdown — PS5", type="GAMING_TOURNAMENT", description="1v1 EA SPORTS FC bracket. Bring your own controller or use ours.", starts_at=s2, ends_at=s2 + timedelta(hours=6),
                             fee=500, participant_limit=32, status="OPEN", cover_url="/static/media/gaming.svg", prizes="Winner ৳10,000 + 10 hr gaming pass")

        for i, (title, cat, url) in enumerate([("Floodlit main turf", "TURF", "turf-night"), ("Five-a-side cage", "TURF", "turf-day"), ("Gaming zone", "GAMING", "gaming"),
                                               ("Racing rig", "GAMING", "gaming"), ("Tournament night", "EVENTS", "turf-night"), ("Players' lounge", "FACILITY", "turf-day")]):
            GalleryItem.objects.create(title=title, category=cat, url=f"/static/media/{url}.svg", alt=title, sort_order=i)
        for i, (scope, q, a) in enumerate([
            ("BOOKING", "Do I need an account to book?", "No. Book as a guest with your mobile number. Create an account to see your history and request match footage."),
            ("BOOKING", "How long is my slot held while I check out?", "Selected slots are locked for you for a few minutes while you complete the booking, so nobody else can take them."),
            ("BOOKING", "Can I cancel or reschedule?", "Yes, up to the cancellation deadline shown on your booking (usually 12 hours before for turf, 2 hours for gaming)."),
            ("GENERAL", "Which payment methods do you accept?", "Cash at the venue, bKash, Nagad, Rocket and bank transfer. Some slots require an advance."),
            ("GENERAL", "Can I get a video of my match?", "Yes. After your match, open the booking in your account and tap Request Match Footage."),
            ("GAMING", "Can I bring my own controller?", "Yes, DualSense and Xbox controllers are welcome on PS5 and PC stations."),
            ("GAMING", "Is there an age limit for VR?", "VR is recommended for ages 10 and above."),
        ]):
            Faq.objects.create(scope=scope, question=q, answer=a, sort_order=i)
        for name, rating, text in [("Rakib H.", 5, "Best turf in Uttara. Lights are bright, grass is great and booking took 30 seconds."),
                                   ("Nusrat J.", 5, "Booked the PS5 station for my brother's birthday — staff were super helpful."),
                                   ("Tanvir A.", 4, "Love that I can get the match video afterwards. Parking can get busy on Fridays.")]:
            Review.objects.create(name=name, rating=rating, text=text, is_published=True)

        for ev, body in SMS.items():
            NotificationTemplate.objects.create(event=ev, channel="SMS", body=body, is_enabled=ev != "promo.offer")
        for ev in ["booking.confirmed", "booking.cancelled", "footage.ready", "payment.received"]:
            NotificationTemplate.objects.create(event=ev, channel="IN_APP", subject="Booking {{booking_id}}", body="{{booking_status}} · {{date}} {{start_time}}")
        NotificationTemplate.objects.create(event="admin.new_booking", channel="IN_APP", subject="New booking {{booking_id}}", body="{{customer_name}} · {{turf_name}}{{gaming_setup}} · {{date}} {{start_time}}")
        NotificationTemplate.objects.create(event="booking.confirmed", channel="EMAIL", subject="Your booking {{booking_id}} is confirmed",
                                            body="Hi {{customer_name}},\n\nYour booking at {{turf_name}}{{gaming_setup}} on {{date}} from {{start_time}} to {{end_time}} is confirmed.\nTotal: {{price}} · Due: {{due_amount}}\n\n{{venue_address}}\n{{business_name}}")
