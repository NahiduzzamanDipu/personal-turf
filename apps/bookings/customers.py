from django.db.models import Count, Max, Sum

from apps.core.errors import bad_request
from apps.core.utils import normalize_bd_phone

from .models import Booking, Customer, CustomerActivity


def upsert_customer(data: dict) -> Customer:
    """Find-or-create by phone (guest bookings). Never overwrites an existing name with blank."""
    phone = normalize_bd_phone(data.get("phone"))
    if not phone:
        raise bad_request("Please enter a valid Bangladesh mobile number", {"phone": ["Enter a valid Bangladesh mobile number (01XXXXXXXXX)"]})
    name = (data.get("name") or "").strip()[:80]
    if len(name) < 2:
        raise bad_request("Please enter your name", {"name": ["Enter your name"]})
    email = (data.get("email") or "").strip() or None
    cust = Customer.objects.select_for_update().filter(phone=phone).first()
    if cust:
        changed = []
        if email and not cust.email:
            cust.email = email
            changed.append("email")
        if data.get("user") and not cust.user_id:
            cust.user = data["user"]
            changed.append("user")
        if changed:
            cust.save(update_fields=changed)
        return cust
    return Customer.objects.create(name=name, phone=phone, email=email, user=data.get("user"))


def log_activity(customer, type_: str, message: str, ref_id="") -> None:
    CustomerActivity.objects.create(customer=customer, type=type_, message=message[:255], ref_id=str(ref_id or ""))


def customer_stats(customer: Customer) -> dict:
    live = Booking.objects.filter(customer=customer).exclude(status__in=["CANCELLED", "REJECTED"])
    agg = live.aggregate(n=Count("id"), paid=Sum("amount_paid"), refunded=Sum("amount_refunded"), last=Max("starts_at"))
    pref = live.values("resource_name").annotate(n=Count("id")).order_by("-n").first()
    return {
        "total_bookings": agg["n"] or 0,
        "total_spent": (agg["paid"] or 0) - (agg["refunded"] or 0),
        "last_booking": agg["last"],
        "preferred": pref["resource_name"] if pref else None,
    }
