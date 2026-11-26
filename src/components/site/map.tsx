import { Navigation, ExternalLink } from "lucide-react";
import { googleMaps } from "@/integrations/maps";
import { buttonClass } from "@/components/ui";

/** Google Map embed with directions CTA. Directions use the keyless Maps URL so they always work. */
export function VenueMap({ lat, lng, address, apiKey, name }: { lat: number; lng: number; address: string; apiKey: string | null; name: string }) {
  const dest = { lat, lng, address };
  return (
    <div className="card overflow-hidden">
      <div className="relative aspect-[4/3] bg-raised sm:aspect-[16/9]">
        <iframe title={`Map showing ${name}`} src={googleMaps.embedUrl(dest, apiKey)} className="absolute inset-0 h-full w-full border-0 grayscale-[35%] invert-[92%] hue-rotate-180" loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen />
      </div>
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted">{address}</p>
        <div className="flex gap-2">
          <a href={googleMaps.directionsUrl(dest)} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "md", "flex-1 sm:flex-none")}>
            <Navigation className="h-4 w-4" /> Directions
          </a>
          <a href={googleMaps.searchUrl(dest)} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "md")} aria-label="Open in Google Maps">
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>
    </div>
  );
}
