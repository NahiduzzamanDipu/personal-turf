import { pageGuard } from "@/server/admin/guard";
import { EntityPage } from "@/components/admin/entity-page";
import { Tabs } from "@/components/admin/tabs";

export const metadata = { title: "Gallery & Content" };

export default async function Page() {
  await pageGuard("content.manage");
  return (
    <Tabs
      tabs={[
        { key: "g", label: "Gallery", content: <EntityPage entity="gallery" /> },
        { key: "f", label: "FAQs", content: <EntityPage entity="faqs" /> },
        { key: "r", label: "Testimonials", content: <EntityPage entity="reviews" /> },
      ]}
    />
  );
}
