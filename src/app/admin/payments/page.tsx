import Link from "next/link";
import { Wallet } from "lucide-react";
import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { Badge, Card, EmptyState, PageHeader, Stat } from "@/components/ui";
import { FilterBar } from "@/components/admin/filter-bar";
import { RankBars } from "@/components/admin/charts";
import { PaymentQueue } from "@/components/admin/payment-queue";
import { formatBDT } from "@/lib/money";
import { addDays, formatDateTime, isValidLocalDate, localToUtc, todayLocal } from "@/lib/time";
import type { Prisma } from "@prisma/client";

export const metadata = { title: "Payments" };

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await pageGuard("payments.view");
  const sp = await searchParams;
  const from = sp.from && isValidLocalDate(sp.from) ? sp.from : addDays(todayLocal(), -29);
  const to = sp.to && isValidLocalDate(sp.to) ? sp.to : todayLocal();
  const span = { gte: localToUtc(from, 0), lt: localToUtc(addDays(to, 1), 0) };
  const where: Prisma.PaymentWhereInput = { createdAt: span };
  if (sp.method) where.method = sp.method;
  if (sp.status) where.status = sp.status;
  if (sp.q) where.OR = [{ transactionId: { contains: sp.q } }, { receiptNo: { contains: sp.q.toUpperCase() } }, { booking: { code: { contains: sp.q.toUpperCase() } } }];
  const [payments, pending, refunds, byMethod, totals, refundTotal, advance] = await Promise.all([
    db.payment.findMany({ where, orderBy: { createdAt: "desc" }, take: 100, include: { booking: { select: { id: true, code: true, type: true } }, customer: { select: { name: true } } } }),
    db.payment.findMany({ where: { status: "PENDING_VERIFICATION" }, orderBy: { createdAt: "asc" }, include: { booking: { select: { id: true, code: true, total: true, depositRequired: true } }, customer: { select: { name: true, phone: true } } } }),
    db.refund.findMany({ where: { status: "PENDING" }, include: { booking: { select: { id: true, code: true, customer: { select: { name: true } } } } } }),
    db.payment.groupBy({ by: ["method"], where: { createdAt: span, status: "COMPLETED" }, _sum: { amount: true } }),
    db.payment.aggregate({ where: { createdAt: span, status: "COMPLETED" }, _sum: { amount: true }, _count: true }),
    db.refund.aggregate({ where: { processedAt: span, status: "COMPLETED" }, _sum: { amount: true } }),
    db.booking.aggregate({ where: { startsAt: { gt: new Date() }, status: { notIn: ["CANCELLED", "REJECTED"] } }, _sum: { amountPaid: true } }),
  ]);
  return (
    <div className="space-y-5">
      <PageHeader title="Payments" subtitle="Collections, verification queue and refunds" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Collected (period)" value={formatBDT(totals._sum.amount ?? 0)} sub={`${totals._count} payments`} />
        <Stat label="Refunded (period)" value={formatBDT(refundTotal._sum.amount ?? 0)} tone="info" />
        <Stat label="Advance held" value={formatBDT(advance._sum.amountPaid ?? 0)} sub="For upcoming bookings" />
        <Stat label="To verify" value={pending.length} tone="warn" sub={`${refunds.length} refunds pending`} />
      </div>
      {can(user, "payments.record") && <PaymentQueue pending={pending.map((p) => ({ id: p.id, amount: p.amount, method: p.method, trx: p.transactionId, code: p.booking?.code ?? "", bookingId: p.booking?.id ?? "", customer: p.customer?.name ?? "", phone: p.customer?.phone ?? "", at: p.createdAt.toISOString() }))} refunds={can(user, "payments.refund") ? refunds.map((r) => ({ id: r.id, amount: r.amount, method: r.method, code: r.booking.code, bookingId: r.booking.id, customer: r.booking.customer.name })) : []} />}
      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <div>
          <FilterBar searchPlaceholder="TrxID, receipt or booking ID" filters={[{ key: "from", label: "From", type: "date" }, { key: "to", label: "To", type: "date" }, { key: "method", label: "Method", type: "select", options: ["CASH", "BKASH", "NAGAD", "ROCKET", "BANK", "CARD", "OTHER"].map((m) => ({ value: m, label: m })) }, { key: "status", label: "Status", type: "select", options: ["COMPLETED", "PENDING_VERIFICATION", "FAILED"].map((m) => ({ value: m, label: m.replace("_", " ").toLowerCase() })) }]} />
          {payments.length ? (
            <div className="card divide-y divide-line/60">
              {payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 p-3.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{formatBDT(p.amount)} · {p.method} <span className="text-muted">· {p.customer?.name}</span></p>
                    <p className="truncate text-xs text-muted">{formatDateTime(p.createdAt)} · {p.receiptNo}{p.transactionId ? ` · ${p.transactionId}` : ""} · {p.booking ? <Link href={`/admin/bookings/${p.booking.id}`} className="text-neon">{p.booking.code}</Link> : "—"}</p>
                  </div>
                  <Badge tone={p.status === "COMPLETED" ? "green" : p.status === "FAILED" ? "red" : "orange"}>{p.status.replace("_", " ").toLowerCase()}</Badge>
                </div>
              ))}
            </div>
          ) : <EmptyState icon={<Wallet className="h-5 w-5" />} title="No payments in this period" />}
        </div>
        <Card className="h-fit p-5"><p className="mb-4 font-semibold">By method</p><RankBars money items={byMethod.map((m) => ({ key: m.method, value: m._sum.amount ?? 0 }))} /></Card>
      </div>
    </div>
  );
}
