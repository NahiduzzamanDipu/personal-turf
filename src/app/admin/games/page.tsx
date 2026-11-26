import { pageGuard } from "@/server/admin/guard";
import { EntityPage } from "@/components/admin/entity-page";
import { Tabs } from "@/components/admin/tabs";

export const metadata = { title: "Games" };

export default async function Page() {
  await pageGuard("gaming.manage_catalog");
  return (
    <Tabs
      tabs={[
        { key: "g", label: "Games", content: <EntityPage entity="games" description="Every game is managed here — assign it to the setups it runs on." /> },
        { key: "c", label: "Categories", content: <EntityPage entity="gameCategories" /> },
      ]}
    />
  );
}
