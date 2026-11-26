import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, isValidLocalDate } from "@/lib/time";

export type BookingFilters = {
  q?: string;
  type?: string;
  status?: string;
  payment?: string;
  resourceId?: string;
  source?: string;
  from?: string;
  to?: string;
  customerId?: string;
};

export function bookingWhere(f: BookingFilters, allowedTypes: ("TURF" | "GAMING")[]): Prisma.BookingWhereInput {
  const where: Prisma.BookingWhereInput = { type: { in: f.type && allowedTypes.includes(f.type as any) ? [f.type] : allowedTypes } };
  if (f.status) where.status = f.status;
  if (f.payment) where.paymentStatus = f.payment;
  if (f.resourceId) where.resourceId = f.resourceId;
  if (f.source) where.source = f.source;
  if (f.customerId) where.customerId = f.customerId;
  if ((f.from && isValidLocalDate(f.from)) || (f.to && isValidLocalDate(f.to))) {
    where.localDate = { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) };
  }
  if (f.q) {
    const q = f.q.trim();
    const digits = q.replace(/\D/g, "");
    where.OR = [
      { code: { contains: q.toUpperCase() } },
      { customer: { name: { contains: q } } },
      ...(digits.length >= 4 ? [{ customer: { phone: { contains: digits.slice(-10) } } }] : []),
      { resourceName: { contains: q } },
    ];
  }
  return where;
}

export async function listBookings(f: BookingFilters, allowedTypes: ("TURF" | "GAMING")[], page = 1, pageSize = 30) {
  const where = bookingWhere(f, allowedTypes);
  const [rows, total, agg] = await Promise.all([
    db.booking.findMany({ where, orderBy: { startsAt: f.from || f.to ? "asc" : "desc" }, skip: (page - 1) * pageSize, take: pageSize, include: { customer: { select: { name: true, phone: true } } } }),
    db.booking.count({ where }),
    db.booking.aggregate({ where, _sum: { total: true, amountPaid: true } }),
  ]);
  return { rows, total, page, pageSize, sumTotal: agg._sum.total ?? 0, sumPaid: agg._sum.amountPaid ?? 0 };
}

export function toCsv(rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    // Neutralise spreadsheet formula injection.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "﻿" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

export { addDays };
