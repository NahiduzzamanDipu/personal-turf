import { db } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/crypto";
import { badRequest, notFound } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { HikvisionClient } from "@/integrations/cctv/hikvision";
import type { NvrCapabilities } from "@/integrations/cctv/types";

export type NvrInput = { name: string; host: string; port: number; protocol: "http" | "https"; username: string; password?: string; timeMode?: "local" | "utc" };

function validateHost(host: string) {
  // Hostname or IP only — no paths, credentials or schemes.
  if (!/^[a-zA-Z0-9.-]{1,253}$/.test(host)) throw badRequest("Enter a hostname or IP address only (no http://, no path)");
}

/** Browser-safe NVR view: never includes the password. */
export async function listNvrs() {
  const rows = await db.nvrDevice.findMany({ orderBy: { createdAt: "asc" }, include: { channels: { orderBy: { channelNo: "asc" }, include: { turfs: true } }, logs: { orderBy: { createdAt: "desc" }, take: 10 } } });
  return rows.map(({ passwordEnc: _p, ...r }) => ({ ...r, capabilities: JSON.parse(r.capabilities || "{}") as Partial<NvrCapabilities>, hasPassword: !!_p }));
}

export async function createNvr(input: NvrInput, actorId: string) {
  validateHost(input.host);
  if (!input.password) throw badRequest("Password is required");
  const nvr = await db.nvrDevice.create({
    data: { name: input.name, host: input.host, port: input.port, protocol: input.protocol, username: input.username, passwordEnc: encrypt(input.password), capabilities: JSON.stringify({ timeMode: input.timeMode ?? "local" }) },
  });
  await audit(actorId, "nvr.create", "NvrDevice", nvr.id, { host: input.host });
  return nvr.id;
}

export async function updateNvr(id: string, input: Partial<NvrInput> & { isActive?: boolean }, actorId: string) {
  const nvr = await db.nvrDevice.findUnique({ where: { id } });
  if (!nvr) throw notFound("NVR");
  if (input.host) validateHost(input.host);
  const caps = JSON.parse(nvr.capabilities || "{}");
  if (input.timeMode) caps.timeMode = input.timeMode;
  await db.nvrDevice.update({
    where: { id },
    data: {
      name: input.name, host: input.host, port: input.port, protocol: input.protocol, username: input.username, isActive: input.isActive,
      capabilities: JSON.stringify(caps),
      ...(input.password ? { passwordEnc: encrypt(input.password) } : {}),
    },
  });
  await audit(actorId, "nvr.update", "NvrDevice", id, { fields: Object.keys(input).filter((k) => k !== "password"), passwordChanged: !!input.password });
}

/** Connects, reads device info, detects capabilities and syncs the channel list. */
export async function testNvr(id: string, actorId: string) {
  const nvr = await db.nvrDevice.findUnique({ where: { id } });
  if (!nvr) throw notFound("NVR");
  const prevCaps = JSON.parse(nvr.capabilities || "{}") as Partial<NvrCapabilities>;
  const client = new HikvisionClient({ host: nvr.host, port: nvr.port, protocol: nvr.protocol, username: nvr.username, password: decrypt(nvr.passwordEnc), timeMode: prevCaps.timeMode ?? "local" });
  const log = (level: string, message: string) => db.nvrLog.create({ data: { nvrId: id, level, message: message.slice(0, 500) } });
  try {
    const info = await client.getDeviceInfo();
    const caps = await client.detectCapabilities();
    const channels = caps.channelList ? await client.listChannels() : [];
    for (const ch of channels) {
      await db.cctvChannel.upsert({ where: { nvrId_channelNo: { nvrId: id, channelNo: ch.channelNo } }, create: { nvrId: id, channelNo: ch.channelNo, name: ch.name }, update: {} });
    }
    await db.nvrDevice.update({ where: { id }, data: { status: "ONLINE", model: info.model ?? nvr.model, firmware: info.firmwareVersion ?? nvr.firmware, serial: info.serialNumber ?? nvr.serial, capabilities: JSON.stringify({ ...caps, timeMode: prevCaps.timeMode ?? "local" }), lastCheckedAt: new Date(), lastError: null } });
    await log("INFO", `Connected: ${info.model ?? "unknown model"} fw ${info.firmwareVersion ?? "?"}; ${channels.length} channels; search=${caps.recordSearch} download=${caps.download}`);
    await audit(actorId, "nvr.test", "NvrDevice", id, { ok: true });
    return { ok: true as const, info, capabilities: caps, channels: channels.length };
  } catch (e: any) {
    const status = /Authentication/.test(e.message) ? "AUTH_FAILED" : "OFFLINE";
    await db.nvrDevice.update({ where: { id }, data: { status, lastCheckedAt: new Date(), lastError: e.message } });
    await log("ERROR", e.message);
    await audit(actorId, "nvr.test", "NvrDevice", id, { ok: false, error: e.message });
    return { ok: false as const, error: e.message as string };
  }
}

export async function setTurfCameras(facilityId: string, channelIds: string[], primaryId: string | null, actorId: string) {
  await db.$transaction([
    db.turfCamera.deleteMany({ where: { facilityId } }),
    ...channelIds.map((channelId) => db.turfCamera.create({ data: { facilityId, channelId, isPrimary: channelId === primaryId } })),
  ]);
  await audit(actorId, "cctv.mapping", "Facility", facilityId, { channelIds, primaryId });
}
