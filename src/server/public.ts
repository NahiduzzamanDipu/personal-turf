import { db } from "@/lib/db";
import { getSetting, getSettings } from "@/lib/settings";
import type { FlowCategory, FlowGame, FlowResource } from "@/components/booking/booking-flow";

export function firstImage(json: string | null | undefined): string | null {
  try {
    const arr = JSON.parse(json ?? "[]");
    return Array.isArray(arr) && typeof arr[0] === "string" ? arr[0] : null;
  } catch {
    return null;
  }
}

export function images(json: string | null | undefined): string[] {
  try {
    const arr = JSON.parse(json ?? "[]");
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function getBookableTurfs() {
  return db.facility.findMany({ where: { isBookable: true, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function turfFlowResources(): Promise<FlowResource[]> {
  const turfs = await getBookableTurfs();
  return turfs.map((t) => ({ id: t.id, name: t.name, subtitle: [t.dimensions, t.sportTypes.split(",").join(" · ")].filter(Boolean).join(" · "), image: firstImage(t.images), pricePerHour: t.hourlyPrice }));
}

export async function gamingFlowData(): Promise<{ resources: FlowResource[]; games: FlowGame[]; categories: FlowCategory[] }> {
  const [setups, games, categories] = await Promise.all([
    db.gamingSetup.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { sortOrder: "asc" }, include: { games: true } }),
    db.game.findMany({ where: { isActive: true, category: { isActive: true } }, orderBy: { name: "asc" } }),
    db.gameCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
  ]);
  return {
    resources: setups.map((s) => ({ id: s.id, name: s.name, subtitle: [s.display, `${s.controllers} controller${s.controllers > 1 ? "s" : ""}`, s.status === "MAINTENANCE" ? "Under maintenance" : null].filter(Boolean).join(" · "), image: firstImage(s.images), pricePerHour: s.hourlyPrice, gameIds: s.games.map((g) => g.gameId) })),
    games: games.map((g) => ({ id: g.id, name: g.name, categoryId: g.categoryId, platform: g.platform, minPlayers: g.minPlayers, maxPlayers: g.maxPlayers, coverUrl: g.coverUrl, hourlyRate: g.hourlyRate })),
    categories: categories.filter((c) => games.some((g) => g.categoryId === c.id)).map((c) => ({ id: c.id, name: c.name })),
  };
}

export async function checkoutConfig() {
  const s = await getSettings(["booking.allowedMethods", "payments.manualInstructions"]);
  return { methods: s["booking.allowedMethods"], instructions: s["payments.manualInstructions"] as Record<string, string> };
}

export async function publicFaqs(scope?: string) {
  return db.faq.findMany({ where: { isActive: true, ...(scope ? { scope: { in: [scope, "GENERAL"] } } : {}) }, orderBy: { sortOrder: "asc" } });
}

export async function upcomingEvents(limit = 6) {
  return db.event.findMany({ where: { status: { in: ["OPEN", "CLOSED", "ONGOING"] }, endsAt: { gt: new Date() } }, orderBy: { startsAt: "asc" }, take: limit });
}

export async function activeOffers() {
  const now = new Date();
  return db.offer.findMany({ where: { isActive: true, OR: [{ endsAt: null }, { endsAt: { gt: now } }], AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }] }, orderBy: { createdAt: "desc" }, take: 4 });
}

export async function mapsEmbedKey() {
  const { loadIntegration } = await import("@/integrations/registry");
  const i = await loadIntegration("maps.google");
  return i?.isEnabled ? i.secrets.embedApiKey || null : null;
}

export async function holdMinutes() {
  return getSetting("booking.holdMinutes");
}
