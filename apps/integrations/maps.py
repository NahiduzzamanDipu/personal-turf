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
    lat1, lng1 = float(a[0]), float(a[1])
    lat2, lng2 = float(b[0]), float(b[1])
    if not all(math.isfinite(x) for x in (lat1, lng1, lat2, lng2)):
        raise ValueError("Coordinates must be finite numbers")
    dlat, dlng = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    h = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2
    h = min(1.0, max(0.0, h))
    return 2 * r * math.asin(math.sqrt(h))
