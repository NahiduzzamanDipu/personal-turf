import type { Metadata } from "next";
import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { getBusiness } from "@/lib/settings";
import { SectionHeading } from "@/components/ui";
import { VenueMap } from "@/components/site/map";
import { ContactForm } from "@/components/site/forms";
import { mapsEmbedKey } from "@/server/public";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Contact & location", alternates: { canonical: "/contact" } };

export default async function ContactPage() {
  const [b, key] = await Promise.all([getBusiness(), mapsEmbedKey()]);
  const wa = b["business.whatsapp"].replace(/\D/g, "");
  const items = [
    { icon: MapPin, label: "Address", value: b["business.address"] },
    { icon: Phone, label: "Phone", value: b["business.phone"], href: `tel:${b["business.phone"]}` },
    { icon: MessageCircle, label: "WhatsApp", value: b["business.whatsapp"], href: `https://wa.me/${wa}` },
    { icon: Mail, label: "Email", value: b["business.email"], href: `mailto:${b["business.email"]}` },
    { icon: Clock, label: "Hours", value: b["business.hours"] },
  ];
  return (
    <div className="container-x py-10">
      <SectionHeading eyebrow="Contact" title="Come play" subtitle="Questions about bookings, tournaments or corporate events? Message us." />
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <VenueMap lat={b["business.lat"]} lng={b["business.lng"]} address={b["business.address"]} apiKey={key} name={b["business.name"]} />
        <div className="grid gap-4">
          <ul className="card divide-y divide-line/60">
            {items.map(({ icon: Icon, label, value, href }) => (
              <li key={label} className="flex items-start gap-3 p-4">
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-neon" />
                <div className="min-w-0">
                  <p className="text-xs text-muted">{label}</p>
                  {href ? <a href={href} className="break-words font-medium hover:text-neon" target={href.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer">{value}</a> : <p className="font-medium">{value}</p>}
                </div>
              </li>
            ))}
          </ul>
          <ContactForm />
        </div>
      </div>
    </div>
  );
}
