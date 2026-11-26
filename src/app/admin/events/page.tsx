import { pageGuard } from "@/server/admin/guard";
import { db } from "@/lib/db";
import { EntityPage } from "@/components/admin/entity-page";
import { Tabs } from "@/components/admin/tabs";
import { Registrations } from "@/components/admin/registrations";

export const metadata = { title: "Events & Tournaments" };

export default async function EventsAdminPage() {
  await pageGuard("events.manage");
  const regs = await db.eventRegistration.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { event: { select: { title: true, fee: true } }, customer: { select: { name: true, phone: true } } } });
  return (
    <Tabs
      tabs={[
        { key: "e", label: "Events", content: <EntityPage entity="events" description="Tournaments and events. Set status to Open to accept registrations on the website." /> },
        { key: "r", label: `Registrations (${regs.length})`, content: <Registrations rows={regs.map((r) => ({ id: r.id, event: r.event.title, fee: r.event.fee, name: r.customer.name, phone: r.customer.phone, team: r.teamName, members: r.members, status: r.status, paid: r.amountPaid, at: r.createdAt.toISOString() }))} /> },
      ]}
    />
  );
}
