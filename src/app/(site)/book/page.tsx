import type { Metadata } from "next";
import { BookingFlow } from "@/components/booking/booking-flow";
import { EmptyState } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { checkoutConfig, getBookableTurfs, turfFlowResources } from "@/server/public";
import { CalendarX } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Book a turf", description: "Check live turf availability by Morning, Evening, Night and Midnight sessions and book instantly.", alternates: { canonical: "/book" } };

export default async function BookPage({ searchParams }: { searchParams: Promise<{ turf?: string }> }) {
  const sp = await searchParams;
  const [resources, turfs, cfg, user] = await Promise.all([turfFlowResources(), getBookableTurfs(), checkoutConfig(), getCurrentUser()]);
  const initial = turfs.find((t) => t.slug === sp.turf)?.id ?? null;
  return (
    <div className="container-x py-6 sm:py-10">
      <h1 className="h-display mb-1 text-2xl sm:text-3xl">Book a turf</h1>
      <p className="mb-6 text-sm text-muted">Pick a pitch, a date and your time. Slots are held for you while you check out.</p>
      {resources.length ? (
        <BookingFlow type="TURF" resources={resources} initialResourceId={initial} methods={cfg.methods} instructions={cfg.instructions} me={user && !user.isStaff ? { name: user.name, phone: user.phone, email: user.email } : null} />
      ) : (
        <EmptyState icon={<CalendarX className="h-5 w-5" />} title="Online booking is not open yet" body="No turfs are accepting bookings right now. Please call us to reserve." />
      )}
    </div>
  );
}
