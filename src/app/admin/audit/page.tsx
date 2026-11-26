import Link from "next/link";
import { pageGuard } from "@/server/admin/guard";
import { db } from "@/lib/db";
import { Card, PageHeader, buttonClass } from "@/components/ui";
import { FilterBar } from "@/components/admin/filter-bar";
import { formatDateTime } from "@/lib/time";

export const metadata = { title: "Audit logs" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("audit.view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const where = { ...(sp.entity ? { entity: sp.entity } : {}), ...(sp.q ? { OR: [{ action: { contains: sp.q } }, { entityId: { contains: sp.q } }] } : {}) };
  const [rows, entities, total] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 50, take: 50, include: { actor: { select: { name: true } } } }),
    db.auditLog.groupBy({ by: ["entity"], _count: { _all: true } }),
    db.auditLog.count({ where }),
  ]);
  return (
    <div>
      <PageHeader title="Audit logs" subtitle={`${total} entries · sensitive values are redacted before storage`} />
      <FilterBar searchPlaceholder="Action or record ID" filters={[{ key: "entity", label: "Entity", type: "select", options: entities.map((e) => ({ value: e.entity, label: `${e.entity} (${e._count._all})` })) }]} />
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-xs">
          <thead className="border-b border-line/70 text-left text-muted"><tr><th className="px-3 py-2">Time</th><th className="px-3 py-2">Actor</th><th className="px-3 py-2">Action</th><th className="px-3 py-2">Entity</th><th className="px-3 py-2">Details</th></tr></thead>
          <tbody className="divide-y divide-line/50">
            {rows.map((r) => (
              <tr key={r.id} className="align-top">
                <td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.createdAt)}</td>
                <td className="px-3 py-2">{r.actor?.name ?? "System / customer"}</td>
                <td className="px-3 py-2 font-medium">{r.action}</td>
                <td className="px-3 py-2">{r.entity}{r.entityId ? <span className="block font-mono text-[10px] text-muted">{r.entityId}</span> : null}</td>
                <td className="max-w-[360px] break-all px-3 py-2 font-mono text-[10px] text-muted">{r.details}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="px-3 py-8 text-center text-muted">No entries.</td></tr>}
          </tbody>
        </table>
      </Card>
      <div className="mt-4 flex justify-end gap-2">
        {page > 1 && <Link className={buttonClass("secondary", "sm")} href={`?${new URLSearchParams({ ...(sp as Record<string, string>), page: String(page - 1) })}`}>Previous</Link>}
        {page * 50 < total && <Link className={buttonClass("secondary", "sm")} href={`?${new URLSearchParams({ ...(sp as Record<string, string>), page: String(page + 1) })}`}>Next</Link>}
      </div>
    </div>
  );
}
