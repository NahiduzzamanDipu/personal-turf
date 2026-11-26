import Link from "next/link";
import { Crown, Users } from "lucide-react";
import { pageGuard } from "@/server/admin/guard";
import { db } from "@/lib/db";
import { Badge, EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { FilterBar } from "@/components/admin/filter-bar";
import { formatBDT } from "@/lib/money";
import { formatDate } from "@/lib/time";
import type { Prisma } from "@prisma/client";

export const metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("customers.view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const where: Prisma.CustomerWhereInput = {};
  if (sp.status) where.status = sp.status;
  if (sp.tag) where.tags = { contains: sp.tag };
  if (sp.q) {
    const digits = sp.q.replace(/\D/g, "");
    where.OR = [{ name: { contains: sp.q } }, { email: { contains: sp.q } }, ...(digits.length >= 4 ? [{ phone: { contains: digits.slice(-10) } }] : [])];
  }
  const [rows, total] = await Promise.all([
    db.customer.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 30, take: 30, include: { _count: { select: { bookings: true } } } }),
    db.customer.count({ where }),
  ]);
  const ids = rows.map((r) => r.id);
  const [spend, last] = await Promise.all([
    db.booking.groupBy({ by: ["customerId"], where: { customerId: { in: ids } }, _sum: { amountPaid: true, amountRefunded: true } }),
    db.booking.groupBy({ by: ["customerId"], where: { customerId: { in: ids } }, _max: { startsAt: true } }),
  ]);
  const spent = new Map(spend.map((s) => [s.customerId, (s._sum.amountPaid ?? 0) - (s._sum.amountRefunded ?? 0)]));
  const lastAt = new Map(last.map((s) => [s.customerId, s._max.startsAt]));
  const pages = Math.ceil(total / 30);
  return (
    <div>
      <PageHeader title="Customers" subtitle={`${total} customers`} />
      <FilterBar searchPlaceholder="Name, phone or email" filters={[{ key: "status", label: "Status", type: "select", options: ["ACTIVE", "VIP", "BLOCKED"].map((v) => ({ value: v, label: v.toLowerCase() })) }]} />
      {!rows.length ? <EmptyState icon={<Users className="h-5 w-5" />} title="No customers found" /> : (
        <div className="card divide-y divide-line/60">
          {rows.map((c) => (
            <Link key={c.id} href={`/admin/customers/${c.id}`} className="flex items-center gap-3 p-4 hover:bg-white/[0.02]">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-raised text-sm font-semibold">{c.name.slice(0, 1).toUpperCase()}</span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate font-medium">{c.name}{c.status === "VIP" && <Crown className="h-3.5 w-3.5 text-warn" />}{c.status === "BLOCKED" && <Badge tone="red">blocked</Badge>}{c.userId && <Badge>account</Badge>}</p>
                <p className="text-xs text-muted">{c.phone} · joined {formatDate(c.createdAt)}{lastAt.get(c.id) ? ` · last ${formatDate(lastAt.get(c.id)!)}` : ""}</p>
              </div>
              <div className="text-right text-sm"><p className="font-semibold">{formatBDT(spent.get(c.id) ?? 0)}</p><p className="text-xs text-muted">{c._count.bookings} booking{c._count.bookings === 1 ? "" : "s"}{c._count.bookings > 1 ? " · repeat" : ""}</p></div>
            </Link>
          ))}
        </div>
      )}
      {pages > 1 && <div className="mt-4 flex justify-end gap-2">{page > 1 && <Link className={buttonClass("secondary", "sm")} href={`?${new URLSearchParams({ ...(sp as Record<string, string>), page: String(page - 1) })}`}>Previous</Link>}{page < pages && <Link className={buttonClass("secondary", "sm")} href={`?${new URLSearchParams({ ...(sp as Record<string, string>), page: String(page + 1) })}`}>Next</Link>}</div>}
    </div>
  );
}
