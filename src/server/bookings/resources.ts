import { db, type Tx } from "@/lib/db";
import { notFound } from "@/lib/errors";
import type { PriceRuleLite, ResourceConfig, ResourceType, SessionCat, SpecialDateLite } from "./types";

export async function loadResource(type: ResourceType, id: string, tx: Tx = db): Promise<ResourceConfig> {
  if (type === "TURF") {
    const f = await tx.facility.findUnique({ where: { id } });
    if (!f || !f.isBookable) throw notFound("Turf");
    return {
      type,
      id: f.id,
      name: f.name,
      basePricePerHour: f.hourlyPrice,
      openMinute: f.openMinute,
      closeMinute: f.closeMinute,
      slotMinutes: f.slotMinutes,
      bufferMinutes: f.bufferMinutes,
      minSlots: f.minSlots,
      maxSlots: f.maxSlots,
      advanceDays: f.advanceDays,
      cancelHoursBefore: f.cancelHoursBefore,
      depositPercent: f.depositPercent,
      isActive: f.isActive,
      underMaintenance: false,
    };
  }
  const s = await tx.gamingSetup.findUnique({ where: { id } });
  if (!s) throw notFound("Gaming setup");
  return {
    type,
    id: s.id,
    name: s.name,
    basePricePerHour: s.hourlyPrice,
    openMinute: s.openMinute,
    closeMinute: s.closeMinute,
    slotMinutes: s.slotMinutes,
    bufferMinutes: 0,
    minSlots: s.minSlots,
    maxSlots: s.maxSlots,
    advanceDays: s.advanceDays,
    cancelHoursBefore: s.cancelHoursBefore,
    depositPercent: s.depositPercent,
    isActive: s.status !== "INACTIVE",
    underMaintenance: s.status === "MAINTENANCE",
  };
}

export async function loadSessions(tx: Tx = db): Promise<SessionCat[]> {
  return tx.sessionCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function loadPriceRules(type: ResourceType, id: string, tx: Tx = db): Promise<PriceRuleLite[]> {
  return tx.priceRule.findMany({
    where: { resourceType: type, isActive: true, OR: [{ resourceId: null }, { resourceId: id }] },
  });
}

export async function loadSpecialDates(dates: string[], type: ResourceType, id: string, tx: Tx = db): Promise<SpecialDateLite[]> {
  const rows = await tx.specialDate.findMany({ where: { date: { in: dates } } });
  return rows.filter((r) => (!r.resourceType || r.resourceType === type) && (!r.resourceId || r.resourceId === id));
}
