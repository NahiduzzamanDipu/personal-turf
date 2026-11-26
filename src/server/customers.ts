import { db, type Tx } from "@/lib/db";
import { badRequest } from "@/lib/errors";
import { normalizeBdPhone } from "@/lib/phone";

/** Find-or-create a customer by phone (guest bookings). Never overwrites an existing name with blank. */
export async function upsertCustomer(tx: Tx, input: { name: string; phone: string; email?: string | null; userId?: string | null }) {
  const phone = normalizeBdPhone(input.phone);
  if (!phone) throw badRequest("Please enter a valid Bangladesh mobile number");
  const name = input.name.trim().slice(0, 80);
  if (name.length < 2) throw badRequest("Please enter your name");
  const existing = await tx.customer.findUnique({ where: { phone } });
  if (existing) {
    return tx.customer.update({
      where: { id: existing.id },
      data: {
        email: input.email || existing.email,
        userId: existing.userId ?? input.userId ?? undefined,
      },
    });
  }
  return tx.customer.create({ data: { name, phone, email: input.email || null, userId: input.userId ?? null } });
}

export async function logCustomerActivity(tx: Tx, customerId: string, type: string, message: string, refId?: string) {
  await tx.customerActivity.create({ data: { customerId, type, message, refId } });
}

export async function customerStats(customerId: string) {
  const [agg, last, pref] = await Promise.all([
    db.booking.aggregate({
      where: { customerId, status: { notIn: ["CANCELLED", "REJECTED"] } },
      _count: true,
      _sum: { amountPaid: true, amountRefunded: true },
    }),
    db.booking.findFirst({ where: { customerId }, orderBy: { startsAt: "desc" } }),
    db.booking.groupBy({ by: ["resourceName"], where: { customerId }, _count: { _all: true }, orderBy: { _count: { resourceName: "desc" } }, take: 1 }),
  ]);
  return {
    totalBookings: agg._count,
    totalSpent: (agg._sum.amountPaid ?? 0) - (agg._sum.amountRefunded ?? 0),
    lastBooking: last?.startsAt ?? null,
    preferredFacility: pref[0]?.resourceName ?? null,
  };
}
