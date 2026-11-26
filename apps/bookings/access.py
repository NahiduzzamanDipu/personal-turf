from apps.core.errors import not_found
from apps.core.utils import sign_token, verify_token

from .models import Booking

GUEST_TTL = 60 * 60 * 24 * 30


def access_token(booking: Booking, ttl=GUEST_TTL) -> str:
    return sign_token({"b": booking.pk}, ttl)


def authorize(request, booking_id, access: str | None = None):
    """Who may act on a booking: staff with view permission, the signed-in owner, or a guest holding a
    signed access token for this booking. Anything else is a 404 so IDs can't be probed.
    Returns (kind, booking) where kind is 'staff' or 'owner'."""
    b = Booking.objects.select_related("customer").filter(pk=booking_id).first() if str(booking_id).isdigit() else None
    if not b:
        raise not_found("Booking")
    u = request.user
    if u.is_authenticated and u.is_staff_member and u.can("gaming.view" if b.type == "GAMING" else "bookings.view", "bookings.view"):
        return "staff", b
    cust = getattr(u, "customer", None) if u.is_authenticated else None
    if cust and cust.pk == b.customer_id:
        return "owner", b
    t = verify_token(access)
    if t and t.get("b") == b.pk:
        return "owner", b
    raise not_found("Booking")
