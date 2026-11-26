import { pageGuard } from "@/server/admin/guard";
import { EntityPage } from "@/components/admin/entity-page";
import { Tabs } from "@/components/admin/tabs";

export const metadata = { title: "Pricing & Packages" };

export default async function Page() {
  await pageGuard("pricing.manage", "coupons.manage");
  return (
    <Tabs
      tabs={[
        { key: "r", label: "Price rules", content: <EntityPage entity="priceRules" description="Peak, off-peak, weekend and special pricing. The highest-priority matching rule sets the hourly price of each slot; otherwise the base price applies." /> },
        { key: "s", label: "Session sections", content: <EntityPage entity="sessions" description="Morning / Evening / Night / Midnight filters on the booking page. Times are fully configurable." /> },
        { key: "d", label: "Holidays & blackouts", content: <EntityPage entity="specialDates" description="Holiday multipliers, event days and closures." /> },
        { key: "p", label: "Packages", content: <EntityPage entity="packages" /> },
      ]}
    />
  );
}
