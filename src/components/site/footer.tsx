import Link from "next/link";
import { Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { getBusiness } from "@/lib/settings";
import { googleMaps } from "@/integrations/maps";

export async function Footer() {
  const b = await getBusiness();
  const social = b["business.social"] as Record<string, string>;
  const wa = b["business.whatsapp"].replace(/\D/g, "");
  const groups: [string, [string, string][]][] = [
    ["Play", [["/book", "Book a turf"], ["/gaming", "Gaming zone"], ["/events", "Tournaments"], ["/pricing", "Pricing & packages"]]],
    ["Venue", [["/about", "About us"], ["/facilities", "Facilities"], ["/gallery", "Gallery"], ["/contact", "Contact & location"]]],
    ["Account", [["/account", "My bookings"], ["/booking/lookup", "Find a booking"], ["/login", "Sign in"], ["/developers", "Developer API"]]],
  ];
  return (
    <footer className="mt-20 border-t border-line/60 bg-surface/40 pb-24 lg:pb-0">
      <div className="container-x grid gap-10 py-12 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <p className="h-display text-lg">{b["business.name"]}</p>
          <p className="mt-2 max-w-xs text-sm text-muted">{b["business.tagline"]}</p>
          <ul className="mt-5 space-y-2.5 text-sm text-muted">
            <li className="flex gap-2.5"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-neon" /><a className="hover:text-ink" href={googleMaps.directionsUrl({ lat: b["business.lat"], lng: b["business.lng"] })} target="_blank" rel="noopener noreferrer">{b["business.address"]}</a></li>
            <li className="flex gap-2.5"><Phone className="h-4 w-4 shrink-0 text-neon" /><a className="hover:text-ink" href={`tel:${b["business.phone"]}`}>{b["business.phone"]}</a></li>
            <li className="flex gap-2.5"><MessageCircle className="h-4 w-4 shrink-0 text-neon" /><a className="hover:text-ink" href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">WhatsApp</a></li>
            <li className="flex gap-2.5"><Mail className="h-4 w-4 shrink-0 text-neon" /><a className="hover:text-ink" href={`mailto:${b["business.email"]}`}>{b["business.email"]}</a></li>
          </ul>
        </div>
        {groups.map(([title, links]) => (
          <div key={title}>
            <p className="text-sm font-semibold">{title}</p>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              {links.map(([href, label]) => (
                <li key={href}><Link className="hover:text-ink" href={href}>{label}</Link></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="container-x flex flex-col gap-3 border-t border-line/60 py-5 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} {b["business.name"]}. {b["business.hours"]}</p>
        <div className="flex gap-4">
          {Object.entries(social).filter(([, v]) => v).map(([k, v]) => (
            <a key={k} href={v} target="_blank" rel="noopener noreferrer" className="capitalize hover:text-ink">{k}</a>
          ))}
        </div>
      </div>
    </footer>
  );
}
