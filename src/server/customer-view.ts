import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { getBookingDetail } from "./bookings/engine";
import { loadResource } from "./bookings/resources";
import { canTransition } from "./bookings/status";
import type { ResourceType } from "./bookings/types";

/** Computes which self-service actions a customer may take on a booking. */
export async function customerBookingView(id: string) {
  const b = await getBookingDetail(id);
  if (!b) return null;
  const cfg = await loadResource(b.type as ResourceType, b.resourceId).catch(() => null);
  const deadline = new Date(b.startsAt.getTime() - (cfg?.cancelHoursBefore ?? 12) * 3600_000);
  const beforeDeadline = Date.now() < deadline.getTime();
  const s = await getSettings(["cctv.maxRequestAgeDays", "cctv.retentionDays"]);
  const cameras = b.type === "TURF" ? await db.turfCamera.findMany({ where: { facilityId: b.resourceId, channel: { isEnabled: true } }, include: { channel: true } }) : [];
  const ended = b.endsAt < new Date();
  const ageOk = (Date.now() - b.endsAt.getTime()) / 86400_000 <= Math.min(s["cctv.maxRequestAgeDays"], s["cctv.retentionDays"]);
  return {
    b,
    actions: {
      canCancel: beforeDeadline && canTransition(b.status, "CANCELLED"),
      canReschedule: beforeDeadline && ["PENDING", "AWAITING_PAYMENT", "CONFIRMED", "RESERVED"].includes(b.status),
      cancelDeadline: deadline.toISOString(),
      canRequestFootage: b.type === "TURF" && ended && ageOk && ["COMPLETED", "CHECKED_IN", "IN_PROGRESS"].includes(b.status) && cameras.length > 0,
      cameras: cameras.map((c) => ({ id: c.channelId, name: c.channel.name })),
    },
  };
}
