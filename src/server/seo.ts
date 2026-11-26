/** schema.org LocalBusiness / SportsActivityLocation + FAQPage for local SEO. */
export function localBusinessJsonLd(b: Record<string, any>, faqs: { question: string; answer: string }[]) {
  const url = process.env.APP_URL ?? "http://localhost:3000";
  const social = Object.values((b["business.social"] ?? {}) as Record<string, string>).filter(Boolean);
  return [
    {
      "@context": "https://schema.org",
      "@type": "SportsActivityLocation",
      name: b["business.name"],
      description: b["business.tagline"],
      url,
      telephone: b["business.phone"],
      email: b["business.email"],
      image: `${url}/media/turf-night.svg`,
      priceRange: "৳৳",
      currenciesAccepted: "BDT",
      paymentAccepted: "Cash, bKash, Nagad, Rocket, Bank transfer",
      address: { "@type": "PostalAddress", streetAddress: b["business.address"], addressLocality: "Dhaka", addressCountry: "BD" },
      geo: { "@type": "GeoCoordinates", latitude: b["business.lat"], longitude: b["business.lng"] },
      sameAs: social,
      potentialAction: { "@type": "ReserveAction", target: `${url}/book` },
    },
    faqs.length
      ? { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })) }
      : null,
  ].filter(Boolean);
}
