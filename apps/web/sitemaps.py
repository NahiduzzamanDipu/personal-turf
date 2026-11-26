from django.contrib.sitemaps import Sitemap

from apps.catalog.models import Event


class StaticSitemap(Sitemap):
    changefreq = "weekly"

    def items(self):
        return ["/", "/book/", "/gaming/", "/facilities/", "/pricing/", "/events/", "/gallery/", "/about/", "/contact/"]

    def location(self, item):
        return item

    def priority(self, item):
        return 1.0 if item == "/" else 0.9 if item == "/book/" else 0.7


class EventSitemap(Sitemap):
    changefreq = "daily"
    priority = 0.6

    def items(self):
        return Event.objects.exclude(status="DRAFT")

    def location(self, obj):
        return f"/events/{obj.slug}/"

    def lastmod(self, obj):
        return obj.updated_at


SITEMAPS = {"static": StaticSitemap, "events": EventSitemap}
