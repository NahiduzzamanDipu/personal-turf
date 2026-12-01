from django.conf import settings
from django.conf.urls.static import static
from django.contrib.sitemaps.views import sitemap
from django.urls import include, path, re_path
from django.views.static import serve

from apps.core.views import cron, healthz
from apps.web.sitemaps import SITEMAPS
from apps.web.views import robots_txt

urlpatterns = [
    path("api/v1/", include("apps.api.urls")),
    path("panel/", include("apps.panel.urls")),
    path("internal/cron/", cron),
    path("health/", healthz, name="health"),
    path("healthz", healthz),
    path("sitemap.xml", sitemap, {"sitemaps": SITEMAPS}, name="sitemap"),
    path("robots.txt", robots_txt),
    path("", include("apps.accounts.urls")),
    path("", include("apps.web.urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
elif settings.SERVE_MEDIA:
    urlpatterns.insert(0, re_path(r"^media/(?P<path>.*)$", serve, {"document_root": settings.MEDIA_ROOT}))

handler404 = "apps.web.views.not_found"
