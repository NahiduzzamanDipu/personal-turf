import re

from django.utils import translation

from .branding import branding_urls
from .models import SiteBranding
from .services import business


def site(request):
    from apps.integrations.maps import directions_url

    user = getattr(request, "user", None)
    b = business()
    branding = SiteBranding.objects.only("updated_at").filter(pk=1).first()
    return {
        "biz": b,
        **branding_urls(branding),
        "lang": translation.get_language() or "en",
        "is_staff_user": bool(user and user.is_authenticated and user.is_staff_member),
        "directions_url": directions_url(b.get("lat"), b.get("lng")),
        "wa_number": re.sub(r"\D", "", b.get("whatsapp") or ""),
    }
