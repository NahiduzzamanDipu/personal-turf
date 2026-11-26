import { pageGuard } from "@/server/admin/guard";
import { EntityPage } from "@/components/admin/entity-page";
import { Tabs } from "@/components/admin/tabs";

export const metadata = { title: "Gaming setups" };

export default async function Page() {
  await pageGuard("gaming.manage_catalog");
  return (
    <Tabs
      tabs={[
        { key: "s", label: "Setups", content: <EntityPage entity="setups" description="Bookable stations. Status Maintenance blocks all slots; Inactive hides the setup." /> },
        { key: "e", label: "Equipment", content: <EntityPage entity="equipment" description="Controllers, headsets, wheels and other gear, with condition tracking." /> },
        { key: "m", label: "Maintenance windows", content: <EntityPage entity="maintenance" /> },
      ]}
    />
  );
}
