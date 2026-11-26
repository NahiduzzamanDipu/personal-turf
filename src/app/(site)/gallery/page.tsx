import type { Metadata } from "next";
import { Images } from "lucide-react";
import { db } from "@/lib/db";
import { EmptyState, SectionHeading } from "@/components/ui";
import { GalleryGrid } from "@/components/site/gallery-grid";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Gallery", alternates: { canonical: "/gallery" } };

export default async function GalleryPage() {
  const items = await db.galleryItem.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  return (
    <div className="container-x py-10">
      <SectionHeading eyebrow="Gallery" title="Matches, nights and setups" />
      {items.length ? <GalleryGrid items={items.map((i) => ({ id: i.id, title: i.title, category: i.category, mediaType: i.mediaType, url: i.url, thumbUrl: i.thumbUrl, alt: i.alt }))} /> : <EmptyState icon={<Images className="h-5 w-5" />} title="No photos yet" />}
    </div>
  );
}
