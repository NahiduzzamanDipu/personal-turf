import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, localToUtc, todayLocal } from "@/lib/time";
import { changeStatus, createBooking, createHold, customerCancel, getAvailability, reschedule } from "@/server/bookings/engine";
import { recordPayment, createRefund } from "@/server/payments";
import { createFootageRequest } from "@/server/footage";
import { runDueJobs } from "@/jobs/queue";
import { jobHandlers } from "@/jobs/handlers";

let turfId: string;
let setupId: string;
let gameId: string;
let staffId: string;
const date = addDays(todayLocal(), 3);
const slot = (minute: number) => localToUtc(date, minute).toISOString();
const customer = { name: "Test Player", phone: "01711000001" };

async function reset() {
  for (const t of ["slotOccupancy", "bookingItem", "bookingStatusHistory", "payment", "refund", "footageRequest", "booking", "customerActivity", "customer", "notificationLog", "job", "maintenanceWindow", "specialDate", "coupon", "setting"] as const) {
    await (db[t] as any).deleteMany();
  }
}

beforeAll(async () => {
  await db.facility.deleteMany();
  await db.gamingSetup.deleteMany();
  await db.gameCategory.deleteMany();
  await db.sessionCategory.deleteMany();
  turfId = (await db.facility.create({ data: { slug: "t", name: "Test Turf", kind: "TURF", isBookable: true, hourlyPrice: 2000, openMinute: 360, closeMinute: 120, slotMinutes: 60, maxSlots: 4, depositPercent: 30, cancelHoursBefore: 12 } })).id;
  const cat = await db.gameCategory.create({ data: { slug: "ps", name: "PS" } });
  setupId = (await db.gamingSetup.create({ data: { slug: "ps5", name: "PS5 01", platformType: "PS5", hourlyPrice: 300, slotMinutes: 30, minSlots: 2, maxSlots: 6, openMinute: 600, closeMinute: 1440 } })).id;
  gameId = (await db.game.create({ data: { slug: "fc", name: "FC", categoryId: cat.id, platform: "PS5", setups: { create: [{ setupId }] } } })).id;
  await db.sessionCategory.create({ data: { key: "night", name: "Night", startMinute: 1080, endMinute: 1440 } });
  const role = await db.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
  staffId = (await db.user.upsert({ where: { email: "staff@turf.test" }, create: { name: "Staff", email: "staff@turf.test", passwordHash: "x", roleId: role.id }, update: {} })).id;
  await db.notificationTemplate.deleteMany();
  await db.notificationTemplate.create({ data: { event: "booking.received", channel: "SMS", body: "Hi {{customer_name}} {{booking_id}}" } });
});

beforeEach(reset);

describe("availability", () => {
  it("lists slots across midnight with session classification", async () => {
    const a = await getAvailability("TURF", turfId, date);
    expect(a.slots).toHaveLength(20);
    expect(a.slots.find((s) => s.startMinute === 1140)?.sessionKey).toBe("night");
    expect(a.slots.every((s) => s.status === "AVAILABLE")).toBe(true);
  });

  it("marks maintenance and blackout correctly", async () => {
    await db.maintenanceWindow.create({ data: { resourceType: "TURF", resourceId: turfId, startsAt: localToUtc(date, 600), endsAt: localToUtc(date, 720) } });
    const a = await getAvailability("TURF", turfId, date);
    expect(a.slots.filter((s) => s.status === "MAINTENANCE")).toHaveLength(2);
    await expect(createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(600)], customer, paymentMethod: "CASH" })).rejects.toThrow(/maintenance/);
    await db.specialDate.create({ data: { date, type: "BLACKOUT", name: "Eid closure" } });
    expect((await getAvailability("TURF", turfId, date)).blackout).toBe("Eid closure");
  });
});

describe("double-booking prevention", () => {
  it("lets exactly one of two concurrent bookings for the same slot succeed", async () => {
    const attempt = (phone: string) => createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(1140), slot(1200)], customer: { name: "Racer", phone }, paymentMethod: "CASH" });
    const results = await Promise.allSettled([attempt("01711000002"), attempt("01711000003"), attempt("01711000004")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected").every((r) => /just taken/.test(String((r as PromiseRejectedResult).reason)))).toBe(true);
    expect(await db.slotOccupancy.count({ where: { kind: "BOOKING" } })).toBe(2);
  });

  it("blocks overlapping bookings even when the slot grid changed", async () => {
    await createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(1140)], customer, paymentMethod: "CASH" });
    await db.facility.update({ where: { id: turfId }, data: { openMinute: 390 } }); // grid now on :30
    await expect(createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(1110)], customer, paymentMethod: "CASH" })).rejects.toThrow(/just taken/);
    await db.facility.update({ where: { id: turfId }, data: { openMinute: 360 } });
  });

  it("supports bookings that cross midnight", async () => {
    const b = await createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(1380), slot(1440)], customer, paymentMethod: "CASH" });
    expect(b.durationMinutes).toBe(120);
    expect(b.endsAt.toISOString()).toBe(localToUtc(date, 1500).toISOString());
  });

  it("rejects past times and non-consecutive selections", async () => {
    await expect(createBooking({ type: "TURF", resourceId: turfId, date: addDays(todayLocal(), -1), slotStarts: [localToUtc(addDays(todayLocal(), -1), 600).toISOString()], customer, paymentMethod: "CASH" })).rejects.toThrow(/past/);
    await expect(createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(600), slot(720)], customer, paymentMethod: "CASH" })).rejects.toThrow(/consecutive/);
  });
});

describe("slot locking", () => {
  it("holds block others, are reusable by the holder, and expire", async () => {
    const h = await createHold({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(900)] });
    expect((await getAvailability("TURF", turfId, date)).slots.find((s) => s.startMinute === 900)?.status).toBe("PENDING");
    expect((await getAvailability("TURF", turfId, date, { holdToken: h.holdToken })).slots.find((s) => s.startMinute === 900)?.heldByMe).toBe(true);
    await expect(createHold({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(900)] })).rejects.toThrow(/just taken/);
    const b = await createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(900)], customer, paymentMethod: "CASH", holdToken: h.holdToken });
    expect(b.status).toBe("PENDING");
    expect(await db.slotOccupancy.count({ where: { kind: "HOLD" } })).toBe(0);
  });

  it("ignores expired locks", async () => {
    await db.slotOccupancy.create({ data: { resourceKey: `TURF:${turfId}`, startsAt: localToUtc(date, 960), endsAt: localToUtc(date, 1020), kind: "HOLD", holdToken: "stale-token-xxxxxxxxxxxxx", expiresAt: new Date(Date.now() - 1000) } });
    expect((await getAvailability("TURF", turfId, date)).slots.find((s) => s.startMinute === 960)?.status).toBe("AVAILABLE");
    await expect(createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(960)], customer, paymentMethod: "CASH" })).resolves.toBeTruthy();
  });
});

describe("lifecycle, payments, cancellation", () => {
  it("prices, applies coupons, records partial payment and auto-confirms on deposit", async () => {
    await db.coupon.create({ data: { code: "TEN", type: "PERCENT", value: 10 } });
    const b = await createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(600), slot(660)], customer, paymentMethod: "BKASH", couponCode: "ten" });
    expect(b).toMatchObject({ subtotal: 4000, discount: 400, total: 3600, depositRequired: 1080, status: "AWAITING_PAYMENT" });
    await recordPayment({ bookingId: b.id, amount: 1080, method: "BKASH", transactionId: "TRX1", actorId: staffId });
    const after = await db.booking.findUniqueOrThrow({ where: { id: b.id } });
    expect(after).toMatchObject({ status: "CONFIRMED", paymentStatus: "PARTIAL", amountPaid: 1080 });
    await expect(recordPayment({ bookingId: b.id, amount: 99999, method: "CASH", actorId: staffId })).rejects.toThrow(/exceeds/);
  });

  it("releases slots on cancellation and handles refunds", async () => {
    const b = await createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(600)], customer, paymentMethod: "CASH" });
    await recordPayment({ bookingId: b.id, amount: 2000, method: "CASH", actorId: staffId });
    await changeStatus(b.id, "CANCELLED", staffId, "Rain");
    expect(await db.slotOccupancy.count({ where: { bookingId: b.id } })).toBe(0);
    await createRefund({ bookingId: b.id, amount: 2000, method: "CASH", actorId: staffId, complete: true });
    expect(await db.booking.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({ status: "REFUNDED", paymentStatus: "REFUNDED" });
    // slot is free again
    await expect(createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(600)], customer: { name: "Other", phone: "01711000009" }, paymentMethod: "CASH" })).resolves.toBeTruthy();
  });

  it("enforces the customer cancellation deadline", async () => {
    const soon = todayLocal();
    const now = new Date();
    const nextHourMinute = Math.ceil((now.getTime() + 6 * 3600_000 - localToUtc(soon, 0).getTime() + 6 * 3600_000) / 3600_000) * 60;
    void nextHourMinute;
    const b = await createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(600)], customer, paymentMethod: "CASH" });
    await db.booking.update({ where: { id: b.id }, data: { startsAt: new Date(Date.now() + 3600_000) } });
    await expect(customerCancel(b.id, b.customerId)).rejects.toThrow(/cancelled up to/);
    await expect(customerCancel(b.id, "someone-else")).rejects.toThrow(/not found/);
  });

  it("reschedules to free slots and frees the old ones", async () => {
    const b = await createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(600)], customer, paymentMethod: "CASH" });
    await reschedule(b.id, { date, slotStarts: [slot(780)] }, { userId: staffId });
    const a = await getAvailability("TURF", turfId, date);
    expect(a.slots.find((s) => s.startMinute === 600)?.status).toBe("AVAILABLE");
    expect(a.slots.find((s) => s.startMinute === 780)?.status).toBe("PENDING");
  });
});

describe("gaming bookings", () => {
  it("books a game on a compatible setup with min-slot rules", async () => {
    await expect(createBooking({ type: "GAMING", resourceId: setupId, gameId, date, slotStarts: [slot(720)], customer, paymentMethod: "CASH" })).rejects.toThrow(/Minimum/);
    const b = await createBooking({ type: "GAMING", resourceId: setupId, gameId, date, slotStarts: [slot(720), slot(750)], customer, paymentMethod: "CASH" });
    expect(b).toMatchObject({ total: 300, gameName: "FC", durationMinutes: 60 });
  });
  it("rejects a game not installed on the setup", async () => {
    const cat = await db.gameCategory.findFirstOrThrow();
    const other = await db.game.create({ data: { slug: `vr-${Date.now()}`, name: "VR", categoryId: cat.id, platform: "VR" } });
    await expect(createBooking({ type: "GAMING", resourceId: setupId, gameId: other.id, date, slotStarts: [slot(720), slot(750)], customer, paymentMethod: "CASH" })).rejects.toThrow(/not available/);
  });
});

describe("notifications", () => {
  it("queues one SMS per event (idempotent) and skips when no provider is configured", async () => {
    const b = await createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(600)], customer, paymentMethod: "CASH" });
    const { notify } = await import("@/server/notifications");
    await notify("booking.received", { bookingId: b.id });
    await notify("booking.received", { bookingId: b.id });
    expect(await db.notificationLog.count({ where: { refId: b.id, event: "booking.received" } })).toBe(1);
    await runDueJobs(jobHandlers);
    expect((await db.notificationLog.findFirstOrThrow({ where: { refId: b.id } })).status).toBe("SKIPPED");
  });
});

describe("footage authorization", () => {
  it("refuses requests for someone else's booking or an unfinished match", async () => {
    const b = await createBooking({ type: "TURF", resourceId: turfId, date, slotStarts: [slot(600)], customer, paymentMethod: "CASH" });
    await expect(createFootageRequest({ bookingId: b.id, customerId: "intruder", segment: "FULL" })).rejects.toThrow(/not found/);
    await expect(createFootageRequest({ bookingId: b.id, customerId: b.customerId, segment: "FULL" })).rejects.toThrow(/after your match/);
  });
});
