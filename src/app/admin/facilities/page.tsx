import { pageGuard } from "@/server/admin/guard";
import { EntityPage } from "@/components/admin/entity-page";
import { Tabs } from "@/components/admin/tabs";

export const metadata = { title: "Turfs & Facilities" };

export default async function Page() {
  await pageGuard("facilities.manage");
  return (
    <Tabs
      tabs={[
        { key: "f", label: "Turfs & facilities", content: <EntityPage entity="facilities" description="Turfs, courts and amenities. Bookable ones get their own calendar, hours, slot rules and pricing." /> },
        { key: "m", label: "Maintenance windows", content: <EntityPage entity="maintenance" description="Block a turf or setup for maintenance. Overlapping slots show as unavailable." /> },
      ]}
    />
  );
}
