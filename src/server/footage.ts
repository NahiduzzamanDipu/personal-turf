import { db } from "@/lib/db";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { decrypt, signToken, verifyToken } from "@/lib/crypto";
import { addMinutes } from "@/lib/time";
import { getSettings } from "@/lib/settings";
import { audit } from "@/lib/audit";
import { privatePath, removePrivate } from "@/lib/storage";
import { enqueueJob } from "@/jobs/queue";
import { notify } from "./notifications";
import { emitWebhook } from "./webhooks";
import { HikvisionClient } from "@/integrations/cctv/hikvision";
import type { NvrCapabilities } from "@/integrations/cctv/types";

export const FOOTAGE_STATUSES = ["REQUESTED", "PENDING_REVIEW", "APPROVED", "SEARCHING", "PROCESSING", "READY", "FAILED", "REJECTED", "EXPIRED"] as const;
export type FootageSegment = "FULL" | "FIRST_HALF" | "SECOND_HALF" | "CUSTOM";

/** Pure: compute the clip window for a booking, applying buffers and segment choice. */
export function footageWindow(
  booking: { startsAt: Date; endsAt: Date },
  segment: FootageSegment,
  buffers: { before: number; after: number },
  custom?: { startsAt: Date; endsAt: Date },
) {
  const s = booking.startsAt;
  const e = booking.endsAt;
  const mid = new Date((s.getTime() + e.getTime()) / 2);
  let start = s;
  let end = e;
  if (segment === "FIRST_HALF") end = mid;
  else if (segment === "SECOND_HALF") start = mid;
  else if (segment === "CUSTOM") {
    if (!custom) throw badRequest("Choose a start and end time");
    if (custom.startsAt >= custom.endsAt) throw badRequest("End time must be after start time");
    // Customers may only request time inside their own booking (+ buffers).
    if (custom.startsAt < addMinutes(s, -buffers.before) || custom.endsAt > addMinutes(e, buffers.after)) throw forbidden("You can only request footage within your booked time");
    return { startsAt: custom.startsAt, endsAt: custom.endsAt };
  }
  return { startsAt: segment === "SECOND_HALF" ? start : addMinutes(start, -buffers.before), endsAt: segment === "FIRST_HALF" ? end : addMinutes(end, buffers.after) };
}

export async function createFootageRequest(input: { bookingId: string; customerId: string; segment: FootageSegment; customStart?: string; customEnd?: string; channelIds?: string[]; note?: string }) {
  const booking = await db.booking.findUnique({ where: { id: input.bookingId } });
  // Ownership check: the booking must belong to the authenticated customer.
  if (!booking || booking.customerId !== input.customerId) throw notFound("Booking");
  if (booking.type !== "TURF") throw badRequest("Footage is available for turf bookings only");
  if (!["COMPLETED", "CHECKED_IN", "IN_PROGRESS"].includes(booking.status) || booking.endsAt > new Date()) throw badRequest("Footage can be requested after your match has ended");
  const s = await getSettings(["cctv.bufferBeforeMinutes", "cctv.bufferAfterMinutes", "cctv.requireApproval", "cctv.maxRequestAgeDays", "cctv.retentionDays"]);
  const ageDays = (Date.now() - booking.endsAt.getTime()) / 86400_000;
  if (ageDays > Math.min(s["cctv.maxRequestAgeDays"], s["cctv.retentionDays"])) throw badRequest("Recordings for this match are no longer retained");
  const open = await db.footageRequest.count({ where: { bookingId: booking.id, status: { in: ["REQUESTED", "PENDING_REVIEW", "APPROVED", "SEARCHING", "PROCESSING"] } } });
  if (open >= 2) throw badRequest("You already have footage requests in progress for this booking");

  const mapped = await db.turfCamera.findMany({ where: { facilityId: booking.resourceId, channel: { isEnabled: true, nvr: { isActive: true } } }, include: { channel: true } });
  if (!mapped.length) throw badRequest("No cameras are mapped to this turf yet. Please contact the front desk.");
  const allowed = new Set(mapped.map((m) => m.channelId));
  const chosen = input.channelIds?.length ? input.channelIds.filter((id) => allowed.has(id)) : mapped.filter((m) => m.isPrimary).map((m) => m.channelId);
  const channelIds = chosen.length ? chosen : [mapped[0].channelId];

  const win = footageWindow(booking, input.segment, { before: s["cctv.bufferBeforeMinutes"], after: s["cctv.bufferAfterMinutes"] }, input.customStart && input.customEnd ? { startsAt: new Date(input.customStart), endsAt: new Date(input.customEnd) } : undefined);
  const fr = await db.footageRequest.create({
    data: {
      bookingId: booking.id,
      customerId: input.customerId,
      segment: input.segment,
      startsAt: win.startsAt,
      endsAt: win.endsAt,
      channelIds: channelIds.join(","),
      status: s["cctv.requireApproval"] ? "PENDING_REVIEW" : "APPROVED",
      note: input.note?.slice(0, 500),
    },
  });
  await db.footageAccessLog.create({ data: { requestId: fr.id, actor: `customer:${input.customerId}`, action: "REQUEST" } });
  await notify("footage.received", { footageRequestId: fr.id });
  if (fr.status === "APPROVED") await enqueueJob("footage.process", { requestId: fr.id }, { uniqueKey: `footage:${fr.id}:1`, maxAttempts: 3 });
  return fr;
}

export async function reviewFootageRequest(id: string, actorId: string, decision: "APPROVE" | "REJECT", reason?: string) {
  const fr = await db.footageRequest.findUnique({ where: { id } });
  if (!fr) throw notFound("Footage request");
  if (!["REQUESTED", "PENDING_REVIEW", "FAILED"].includes(fr.status)) throw badRequest("This request has already been reviewed");
  if (decision === "REJECT") {
    const u = await db.footageRequest.update({ where: { id }, data: { status: "REJECTED", rejectReason: reason ?? null, reviewedById: actorId } });
    await audit(actorId, "footage.reject", "FootageRequest", id, { reason });
    await notify("footage.rejected", { footageRequestId: id, extra: reason });
    return u;
  }
  const u = await db.footageRequest.update({ where: { id }, data: { status: "APPROVED", reviewedById: actorId } });
  await audit(actorId, "footage.approve", "FootageRequest", id);
  await enqueueJob("footage.process", { requestId: id }, { uniqueKey: `footage:${id}:${Date.now()}`, maxAttempts: 3 });
  return u;
}

async function nvrClient(nvr: { host: string; port: number; protocol: string; username: string; passwordEnc: string; capabilities: string }) {
  const caps = JSON.parse(nvr.capabilities || "{}") as Partial<NvrCapabilities>;
  return new HikvisionClient({ host: nvr.host, port: nvr.port, protocol: nvr.protocol, username: nvr.username, password: decrypt(nvr.passwordEnc), timeMode: caps.timeMode ?? "local" });
}

/**
 * Job: search recordings on each mapped channel and export clips.
 * If the device can't search/export via API, switch to ADMIN_ASSISTED and tell staff —
 * we never mark a request READY without an actual file.
 */
export async function processFootageRequest({ requestId }: { requestId: string }) {
  const fr = await db.footageRequest.findUnique({ where: { id: requestId } });
  if (!fr || !["APPROVED", "SEARCHING", "PROCESSING"].includes(fr.status)) return;
  const channels = await db.cctvChannel.findMany({ where: { id: { in: fr.channelIds.split(",") } }, include: { nvr: true } });
  await db.footageRequest.update({ where: { id: requestId }, data: { status: "SEARCHING" } });
  const ttlHours = (await getSettings(["cctv.linkTtlHours"]))["cctv.linkTtlHours"];
  let produced = 0;
  const problems: string[] = [];
  for (const ch of channels) {
    const caps = JSON.parse(ch.nvr.capabilities || "{}") as Partial<NvrCapabilities>;
    if (!caps.recordSearch || !caps.download) {
      problems.push(`${ch.name}: device does not support automated export`);
      continue;
    }
    try {
      const client = await nvrClient(ch.nvr);
      const segments = await client.searchRecordings(ch.channelNo, fr.startsAt, fr.endsAt);
      if (!segments.length) {
        problems.push(`${ch.name}: no recordings found for this time`);
        continue;
      }
      await db.footageRequest.update({ where: { id: requestId }, data: { status: "PROCESSING" } });
      // Ask the NVR for exactly the requested window on the first matching track.
      const uri = withTimeRange(segments[0].playbackURI, segments[0], fr.startsAt, fr.endsAt, caps.timeMode ?? "local");
      const key = `footage/${requestId}/${ch.id}.mp4`;
      const r = await client.downloadSegment(uri, privatePath(key));
      await db.footageFile.create({ data: { requestId, channelId: ch.id, storageKey: key, sizeBytes: r.bytes, mimeType: r.contentType.includes("mp4") ? "video/mp4" : r.contentType, expiresAt: new Date(Date.now() + ttlHours * 3600_000) } });
      await db.nvrLog.create({ data: { nvrId: ch.nvrId, level: "INFO", message: `Exported clip for request ${requestId} (${r.bytes} bytes)` } });
      produced++;
    } catch (e: any) {
      problems.push(`${ch.name}: ${e.message}`);
      await db.nvrLog.create({ data: { nvrId: ch.nvrId, level: "ERROR", message: `Footage ${requestId}: ${e.message}`.slice(0, 500) } });
    }
  }
  if (produced) {
    await db.footageRequest.update({ where: { id: requestId }, data: { status: "READY", adminNote: problems.join("\n") || null } });
    await notify("footage.ready", { footageRequestId: requestId });
    await emitWebhook("footage.ready", { requestId, bookingId: fr.bookingId });
  } else {
    await db.footageRequest.update({ where: { id: requestId }, data: { status: "FAILED", mode: "ADMIN_ASSISTED", adminNote: `Automatic export unavailable. Export manually from the NVR and upload.\n${problems.join("\n")}` } });
    await notify("admin.alert", { extra: `Footage request needs manual export: ${problems[0] ?? "unknown error"}` , dedupeSuffix: `:${requestId}` });
  }
}

function withTimeRange(uri: string, seg: { startTime: string; endTime: string }, start: Date, end: Date, mode: "local" | "utc") {
  // playbackURI typically carries starttime/endtime query params; narrow them to the request window.
  const fmt = (d: Date) => {
    const t = mode === "local" ? new Date(d.getTime() + 6 * 3600_000) : d;
    return t.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  };
  if (!/starttime=/i.test(uri)) return uri;
  return uri.replace(/starttime=[^&]+/i, `starttime=${fmt(start)}`).replace(/endtime=[^&]+/i, `endtime=${fmt(end)}`);
}

/** Admin-assisted path: staff upload a clip exported by hand. */
export async function attachManualFootage(requestId: string, actorId: string, storageKey: string, sizeBytes: number, mimeType: string) {
  const ttlHours = (await getSettings(["cctv.linkTtlHours"]))["cctv.linkTtlHours"];
  await db.footageFile.create({ data: { requestId, storageKey, sizeBytes, mimeType, expiresAt: new Date(Date.now() + ttlHours * 3600_000) } });
  await db.footageRequest.update({ where: { id: requestId }, data: { status: "READY", mode: "ADMIN_ASSISTED", reviewedById: actorId } });
  await audit(actorId, "footage.upload", "FootageRequest", requestId);
  await notify("footage.ready", { footageRequestId: requestId });
}

/** Issues a short-lived signed URL. Caller must already have verified ownership/role. */
export function signedFootageUrl(fileId: string, actor: string, ttlSeconds = 900) {
  return `/api/v1/footage/files/${fileId}?t=${encodeURIComponent(signToken({ f: fileId, a: actor }, ttlSeconds))}`;
}

export function verifyFootageToken(fileId: string, token: string) {
  const data = verifyToken<{ f: string; a: string }>(token);
  if (!data || data.f !== fileId) return null;
  return data;
}

/** Retention: deletes expired files and marks requests EXPIRED. Run daily by the worker. */
export async function purgeExpiredFootage(now = new Date()) {
  const files = await db.footageFile.findMany({ where: { expiresAt: { lte: now } } });
  for (const f of files) {
    await removePrivate(f.storageKey).catch(() => {});
    await db.footageFile.delete({ where: { id: f.id } });
  }
  const reqIds = [...new Set(files.map((f) => f.requestId))];
  for (const id of reqIds) {
    const remaining = await db.footageFile.count({ where: { requestId: id } });
    if (!remaining) await db.footageRequest.update({ where: { id }, data: { status: "EXPIRED" } });
  }
  return files.length;
}
