import { pageGuard } from "@/server/admin/guard";
import { EntityPage } from "@/components/admin/entity-page";
import { Tabs } from "@/components/admin/tabs";

export const metadata = { title: "Offers & Coupons" };

export default async function Page() {
  await pageGuard("coupons.manage");
  return (
    <Tabs
      tabs={[
        { key: "c", label: "Coupons", content: <EntityPage entity="coupons" description="Percentage or fixed discounts with validity, usage limits, minimum spend and customer-group targeting." /> },
        { key: "o", label: "Offers (shown on site)", content: <EntityPage entity="offers" /> },
      ]}
    />
  );
}
