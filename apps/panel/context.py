from .nav import nav_for


def panel(request):
    u = getattr(request, "user", None)
    if not request.path.startswith(("/panel/", "/account/password/")) or not (u and u.is_authenticated and u.is_staff_member):
        return {}
    from apps.notifications.models import InAppNotification

    items = nav_for(u)
    path = request.path
    active = max((h for h, _, _ in items if path.startswith(h) and (h != "/panel/" or path == "/panel/")), key=len, default="")
    # CRUD sub-pages map to their group's nav entry
    alias = {"/panel/c/maintenance/": "/panel/c/facilities/", "/panel/c/game-categories/": "/panel/c/games/", "/panel/c/equipment/": "/panel/c/setups/",
             "/panel/c/sessions/": "/panel/c/price-rules/", "/panel/c/special-dates/": "/panel/c/price-rules/", "/panel/c/packages/": "/panel/c/price-rules/",
             "/panel/c/offers/": "/panel/c/coupons/", "/panel/c/faqs/": "/panel/c/gallery/", "/panel/c/reviews/": "/panel/c/gallery/",
             "/panel/c/templates/": "/panel/sms/", "/panel/c/webhooks/": "/panel/integrations/"}
    for k, v in alias.items():
        if path.startswith(k):
            active = v
    return {"nav": items, "nav_active": active, "unread": InAppNotification.objects.filter(user=u, read_at__isnull=True).count()}
