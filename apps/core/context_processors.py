import re

from django.utils import translation

from .services import business


def site(request):
    from apps.integrations.maps import directions_url

    user = getattr(request, "user", None)
    b = business()
    return {
        "biz": b,
        "lang": translation.get_language() or "en",
        "is_staff_user": bool(user and user.is_authenticated and user.is_staff_member),
        "directions_url": directions_url(b.get("lat"), b.get("lng")),
        "wa_number": re.sub(r"\D", "", b.get("whatsapp") or ""),
    }
