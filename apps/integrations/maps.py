"""Google Maps helpers. Directions use the documented Maps URLs API (no key), so navigation keeps
working even when the embed key is missing or the Maps API is unavailable."""
import math
from urllib.parse import quote, urlencode

from .registry import load


def _dest(lat=None, lng=None, address=""):
    return f"{lat},{lng}" if lat is not None and lng is not None else address


def directions_url(lat=None, lng=None, address="", place_id=None):
    p = {"api": "1", "destination": _dest(lat, lng, address), "travelmode": "driving"}
    if place_id:
        p["destination_place_id"] = place_id
    return "https://www.google.com/maps/dir/?" + urlencode(p)


def search_url(lat=None, lng=None, address="", place_id=None):
    p = {"api": "1", "query": _dest(lat, lng, address)}
    if place_id:
        p["query_place_id"] = place_id
    return "https://www.google.com/maps/search/?" + urlencode(p)


def embed_url(lat=None, lng=None, address="", api_key=None):
    q = quote(_dest(lat, lng, address))
    if api_key:
        return f"https://www.google.com/maps/embed/v1/place?key={quote(api_key)}&q={q}&zoom=16"
    return f"https://maps.google.com/maps?q={q}&z=16&output=embed"


def embed_key():
    i = load("maps.google")
    return i["secrets"].get("embedApiKey") if i and i["enabled"] else None


def haversine_km(a, b):
    r = 6371
    dlat, dlng = math.radians(b[0] - a[0]), math.radians(b[1] - a[1])
    h = math.sin(dlat / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(dlng / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))
