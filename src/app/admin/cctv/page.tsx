import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { listNvrs } from "@/server/cctv";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/admin/tabs";
import { FootageQueue, NvrManager } from "@/components/admin/cctv";
import { getSettings } from "@/lib/settings";

export const metadata = { title: "CCTV & Footage" };

export default async function CctvPage() {
  const user = await pageGuard("cctv.requests", "cctv.devices");
  const s = await getSettings(["cctv.requireApproval", "cctv.bufferBeforeMinutes", "cctv.bufferAfterMinutes", "cctv.linkTtlHours", "cctv.retentionDays"]);
  const requests = can(user, "cctv.requests")
    ? await db.footageRequest.findMany({ orderBy: [{ createdAt: "desc" }], take: 100, include: { booking: { select: { id: true, code: true, resourceName: true } }, customer: { select: { name: true, phone: true } }, _count: { select: { files: true } } } })
    : [];
  const tabs = [];
  if (can(user, "cctv.requests")) {
    tabs.push({
      key: "q",
      label: `Footage requests${requests.filter((r) => ["REQUESTED", "PENDING_REVIEW", "FAILED"].includes(r.status)).length ? ` (${requests.filter((r) => ["REQUESTED", "PENDING_REVIEW", "FAILED"].includes(r.status)).length})` : ""}`,
      content: <FootageQueue canDownload requests={requests.map((r) => ({ id: r.id, status: r.status, mode: r.mode, segment: r.segment, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(), createdAt: r.createdAt.toISOString(), note: r.note, adminNote: r.adminNote, rejectReason: r.rejectReason, booking: r.booking, customer: r.customer, files: r._count.files }))} />,
    });
  }
  if (can(user, "cctv.devices")) {
    const [nvrs, turfs] = await Promise.all([listNvrs(), db.facility.findMany({ where: { isBookable: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } })]);
    tabs.push({ key: "d", label: "Devices & cameras", content: <NvrManager turfs={turfs} nvrs={JSON.parse(JSON.stringify(nvrs))} /> });
  }
  return (
    <div>
      <PageHeader title="CCTV & Match Footage" subtitle={`Approval ${s["cctv.requireApproval"] ? "required" : "automatic"} · buffer −${s["cctv.bufferBeforeMinutes"]}/+${s["cctv.bufferAfterMinutes"]} min · links expire after ${s["cctv.linkTtlHours"]} h · retention ${s["cctv.retentionDays"]} days`} />
      <Tabs tabs={tabs} />
    </div>
  );
}
