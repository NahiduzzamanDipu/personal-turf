import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Navigation } from "lucide-react";
import { authorizeBooking } from "@/server/access";
import { customerBookingView } from "@/server/customer-view";
import { BookingSummary } from "@/components/booking/booking-detail";
import { CustomerActions } from "@/components/booking/customer-actions";
import { getBusiness } from "@/lib/settings";
import { googleMaps } from "@/integrations/maps";
import { buttonClass } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your booking", robots: { index: false } };

export default async function BookingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ access?: string }> }) {
  const [{ id }, { access }] = await Promise.all([params, searchParams]);
  try {
    await authorizeBooking(id, access);
  } catch {
    notFound();
  }
  const [view, biz] = await Promise.all([customerBookingView(id), getBusiness()]);
  if (!view) notFound();
  const { b, actions } = view;
  return (
    <div className="container-x max-w-2xl py-8">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="h-display text-2xl">Your booking</h1>
        <Link href="/account" className="text-sm text-muted hover:text-ink">All bookings</Link>
      </div>
      <div className="grid gap-4">
        <BookingSummary b={b} />
        <a href={googleMaps.directionsUrl({ lat: biz["business.lat"], lng: biz["business.lng"] })} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "md")}>
          <Navigation className="h-4 w-4" /> Directions to {biz["business.name"]}
        </a>
        <CustomerActions
          bookingId={b.id}
          access={access}
          type={b.type}
          status={b.status}
          resourceId={b.resourceId}
          slotCount={b.items.length}
          footage={b.footageRequests.map((f) => ({ id: f.id, status: f.status, segment: f.segment, createdAt: f.createdAt.toISOString(), rejectReason: f.rejectReason, files: f.files.map((x) => ({ id: x.id, expiresAt: x.expiresAt.toISOString(), sizeBytes: x.sizeBytes })) }))}
          {...actions}
        />
      </div>
    </div>
  );
}
