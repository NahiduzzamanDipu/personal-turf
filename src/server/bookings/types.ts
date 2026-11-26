export type ResourceType = "TURF" | "GAMING";

/** Normalized scheduling config shared by turfs and gaming setups. */
export type ResourceConfig = {
  type: ResourceType;
  id: string;
  name: string;
  basePricePerHour: number;
  openMinute: number;
  closeMinute: number; // <= openMinute means the day runs past midnight
  slotMinutes: number;
  bufferMinutes: number;
  minSlots: number;
  maxSlots: number;
  advanceDays: number;
  cancelHoursBefore: number;
  depositPercent: number;
  isActive: boolean;
  underMaintenance: boolean;
};

export type SessionCat = { key: string; name: string; nameBn?: string | null; startMinute: number; endMinute: number; sortOrder: number };

export type PriceRuleLite = {
  id: string;
  name: string;
  label: string;
  resourceId: string | null;
  daysOfWeek: string;
  startMinute: number;
  endMinute: number;
  dateFrom: Date | null;
  dateTo: Date | null;
  pricePerHour: number;
  priority: number;
};

export type SpecialDateLite = {
  date: string;
  type: string; // HOLIDAY | BLACKOUT | EVENT
  name: string;
  resourceType: string | null;
  resourceId: string | null;
  priceMultiplierPct: number | null;
};

export type SlotStatus = "AVAILABLE" | "BOOKED" | "PENDING" | "UNAVAILABLE" | "MAINTENANCE";

export type Slot = {
  startsAt: string; // ISO
  endsAt: string;
  startMinute: number; // minutes from operating-day local midnight (can exceed 1440)
  label: string; // "6:00 PM"
  sessionKey: string | null;
  status: SlotStatus;
  pricePerHour: number;
  price: number;
  priceLabel: string;
  heldByMe?: boolean;
};

export const resourceKey = (type: ResourceType, id: string) => `${type}:${id}`;
