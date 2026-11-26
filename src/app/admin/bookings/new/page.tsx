import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { BookingFlow } from "@/components/booking/booking-flow";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/admin/tabs";
import { gamingFlowData, turfFlowResources } from "@/server/public";

export const metadata = { title: "New booking" };
const METHODS = ["CASH", "BKASH", "NAGAD", "ROCKET", "BANK", "CARD", "OTHER"];

export default async function NewBookingPage() {
  const user = await pageGuard("bookings.create", "gaming.manage_bookings");
  const [turfs, gaming] = await Promise.all([turfFlowResources(), gamingFlowData()]);
  const tabs = [];
  if (can(user, "bookings.create")) tabs.push({ key: "turf", label: "Turf", content: <BookingFlow admin type="TURF" resources={turfs} methods={METHODS} instructions={{}} me={null} days={60} /> });
  if (can(user, "gaming.manage_bookings")) tabs.push({ key: "gaming", label: "Gaming", content: <BookingFlow admin type="GAMING" resources={gaming.resources} games={gaming.games} categories={gaming.categories} methods={METHODS} instructions={{}} me={null} days={30} /> });
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="New booking" subtitle="Phone and walk-in bookings. Payments can be recorded on the booking afterwards." />
      <Tabs tabs={tabs} />
    </div>
  );
}
