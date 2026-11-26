import type { MetadataRoute } from "next";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.APP_URL ?? "http://localhost:3000";
  const events = await db.event.findMany({ where: { status: { not: "DRAFT" } }, select: { slug: true, updatedAt: true } });
  const pages = ["", "/book", "/gaming", "/facilities", "/pricing", "/events", "/gallery", "/about", "/contact"];
  return [
    ...pages.map((p) => ({ url: `${base}${p}`, changeFrequency: p === "/book" ? ("hourly" as const) : ("weekly" as const), priority: p === "" ? 1 : p === "/book" ? 0.9 : 0.7 })),
    ...events.map((e) => ({ url: `${base}/events/${e.slug}`, lastModified: e.updatedAt, changeFrequency: "daily" as const, priority: 0.6 })),
  ];
}
