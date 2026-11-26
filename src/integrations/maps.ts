// Google Maps helpers. Directions use the documented Maps URLs API (no key required),
// so navigation keeps working even if the embed key is missing or the Maps API is down.

export interface MapsProviderInterface {
  directionsUrl(dest: { lat?: number; lng?: number; address?: string; placeId?: string }): string;
  searchUrl(dest: { lat?: number; lng?: number; address?: string; placeId?: string }): string;
  embedUrl(dest: { lat?: number; lng?: number; address?: string }, apiKey?: string | null): string;
}

function destination(d: { lat?: number; lng?: number; address?: string }) {
  if (typeof d.lat === "number" && typeof d.lng === "number") return `${d.lat},${d.lng}`;
  return d.address ?? "";
}

export const googleMaps: MapsProviderInterface = {
  directionsUrl(d) {
    const p = new URLSearchParams({ api: "1", destination: destination(d), travelmode: "driving" });
    if (d.placeId) p.set("destination_place_id", d.placeId);
    return `https://www.google.com/maps/dir/?${p}`;
  },
  searchUrl(d) {
    const p = new URLSearchParams({ api: "1", query: destination(d) });
    if (d.placeId) p.set("query_place_id", d.placeId);
    return `https://www.google.com/maps/search/?${p}`;
  },
  embedUrl(d, apiKey) {
    const q = encodeURIComponent(destination(d));
    // With a key: official Maps Embed API. Without: the legacy keyless embed (output=embed) as fallback.
    return apiKey ? `https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(apiKey)}&q=${q}&zoom=16` : `https://maps.google.com/maps?q=${q}&z=16&output=embed`;
  },
};

/** Great-circle distance in km (used for the optional "x km away" hint). */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
