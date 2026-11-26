from django.conf import settings
from django.conf.urls.static import static
from django.contrib.sitemaps.views import sitemap
from django.urls import include, path

from apps.web.sitemaps import SITEMAPS
from apps.web.views import robots_txt

urlpatterns = [
    path("api/v1/", include("apps.api.urls")),
    path("panel/", include("apps.panel.urls")),
    path("sitemap.xml", sitemap, {"sitemaps": SITEMAPS}, name="sitemap"),
    path("robots.txt", robots_txt),
    path("", include("apps.accounts.urls")),
    path("", include("apps.web.urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

handler404 = "apps.web.views.not_found"
