import { describe, expect, it } from "vitest";
import { addDays, formatDate, formatMinute, isValidLocalDate, localToUtc, utcToLocal } from "@/lib/time";
import { formatBDT } from "@/lib/money";
import { normalizeBdPhone } from "@/lib/phone";
import { decrypt, encrypt, signToken, verifyToken } from "@/lib/crypto";
import { redact, redactUrl } from "@/lib/redact";
import { classifySession, effectiveClose, generateGrid, inMinuteRange, validateSelection } from "@/server/bookings/slots";
import { evaluateCoupon, priceSlot, type CouponLite } from "@/server/bookings/pricing";
import { canTransition } from "@/server/bookings/status";
import { renderTemplate } from "@/server/notifications";
import { parseResponse } from "@/integrations/sms/bulksmsbd";
import { buildDigestHeader, parseDigestChallenge } from "@/integrations/cctv/digest";
import { buildSearchXml, isapiTime, xmlBlocks, xmlTag } from "@/integrations/cctv/hikvision";
import { googleMaps } from "@/integrations/maps";
import { footageWindow } from "@/server/footage";
import { DEFAULT_ROLES } from "@/lib/permissions";

describe("time (Asia/Dhaka)", () => {
  it("converts local to UTC with +6 offset", () => {
    expect(localToUtc("2026-12-01", 360).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(utcToLocal(new Date("2026-12-01T18:30:00Z"))).toMatchObject({ date: "2026-12-02", minute: 30 });
  });
  it("formats DD MMM YYYY and 12-hour time", () => {
    expect(formatDate("2026-03-05")).toBe("05 Mar 2026");
    expect(formatMinute(0)).toBe("12:00 AM");
    expect(formatMinute(750)).toBe("12:30 PM");
    expect(formatMinute(1440 + 90)).toBe("1:30 AM");
  });
  it("validates dates and adds days across months", () => {
    expect(isValidLocalDate("2026-02-30")).toBe(false);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("money & phone", () => {
  it("uses BDT with South Asian grouping", () => expect(formatBDT(123456)).toBe("৳1,23,456"));
  it("normalizes Bangladesh numbers", () => {
    expect(normalizeBdPhone("01712-345678")).toBe("+8801712345678");
    expect(normalizeBdPhone("+880 1712 345678")).toBe("+8801712345678");
    expect(normalizeBdPhone("01212345678")).toBeNull();
    expect(normalizeBdPhone("12345")).toBeNull();
  });
});

describe("crypto", () => {
  it("round-trips AES-GCM", () => expect(decrypt(encrypt("nvr-pass"))).toBe("nvr-pass"));
  it("rejects tampered and expired tokens", () => {
    const t = signToken({ f: "file1" }, 60);
    expect(verifyToken(t)?.f).toBe("file1");
    expect(verifyToken(t.slice(0, -2) + "xx")).toBeNull();
    expect(verifyToken(signToken({ f: "x" }, -1))).toBeNull();
  });
  it("redacts secrets", () => {
    expect(redact({ api_key: "k", nested: { password: "p", ok: 1 } })).toEqual({ api_key: "[REDACTED]", nested: { password: "[REDACTED]", ok: 1 } });
    expect(redactUrl("https://x.test/a?api_key=secret&n=1")).toContain("api_key=REDACTED");
  });
});

describe("slot grid", () => {
  const cfg = { openMinute: 360, closeMinute: 120, slotMinutes: 60, bufferMinutes: 0 };
  it("handles overnight operating hours (crossing midnight)", () => {
    expect(effectiveClose(360, 120)).toBe(1560);
    const grid = generateGrid(cfg, "2026-12-01");
    expect(grid).toHaveLength(20); // 6 AM → 2 AM
    const last = grid[grid.length - 1];
    expect(utcToLocal(last.startsAt)).toMatchObject({ date: "2026-12-02", minute: 60 });
  });
  it("applies buffer between slots", () => {
    const g = generateGrid({ openMinute: 420, closeMinute: 1380, slotMinutes: 90, bufferMinutes: 15 }, "2026-12-01");
    expect(g[1].startMinute - g[0].startMinute).toBe(105);
  });
  it("classifies into wrap-around sessions", () => {
    const sessions = [
      { key: "night", name: "Night", startMinute: 1080, endMinute: 1440, sortOrder: 3 },
      { key: "midnight", name: "Midnight", startMinute: 0, endMinute: 360, sortOrder: 4 },
      { key: "late", name: "Late", startMinute: 1320, endMinute: 120, sortOrder: 5 },
    ];
    expect(classifySession(1440 + 60, sessions)?.key).toBe("midnight");
    expect(classifySession(1100, sessions)?.key).toBe("night");
    expect(inMinuteRange(30, 1320, 120)).toBe(true);
    expect(inMinuteRange(200, 1320, 120)).toBe(false);
  });
  it("requires consecutive selections within limits", () => {
    const grid = generateGrid(cfg, "2026-12-01");
    const iso = (i: number) => grid[i].startsAt.toISOString();
    expect(validateSelection(grid, [iso(0), iso(2)], { minSlots: 1, maxSlots: 4 }).ok).toBe(false);
    expect(validateSelection(grid, [iso(2), iso(1)], { minSlots: 1, maxSlots: 4 }).ok).toBe(true);
    expect(validateSelection(grid, [iso(0), iso(1), iso(2)], { minSlots: 1, maxSlots: 2 }).ok).toBe(false);
    expect(validateSelection(grid, ["2026-12-01T00:15:00Z"], { minSlots: 1, maxSlots: 2 }).ok).toBe(false);
  });
});

describe("pricing", () => {
  const rule = (o: Partial<Parameters<typeof priceSlot>[3][number]>) => ({ id: "r", name: "r", label: "PEAK", resourceId: null, daysOfWeek: "0,1,2,3,4,5,6", startMinute: 1080, endMinute: 1380, dateFrom: null, dateTo: null, pricePerHour: 3000, priority: 10, ...o });
  it("uses base price when no rule matches", () => {
    expect(priceSlot(localToUtc("2026-12-01", 600), 60, 2000, [rule({})]).amount).toBe(2000);
  });
  it("applies highest-priority rule and pro-rates by duration", () => {
    const p = priceSlot(localToUtc("2026-12-01", 1140), 90, 2000, [rule({}), rule({ id: "x", pricePerHour: 3500, priority: 20 })]);
    expect(p).toMatchObject({ pricePerHour: 3500, amount: 5250, ruleId: "x" });
  });
  it("prefers resource-specific rule on equal priority and applies holiday multiplier", () => {
    const p = priceSlot(localToUtc("2026-12-01", 1140), 60, 2000, [rule({ id: "all" }), rule({ id: "mine", resourceId: "t1", pricePerHour: 2800 })], [{ date: "2026-12-01", type: "HOLIDAY", name: "Victory Day", resourceType: null, resourceId: null, priceMultiplierPct: 150 }]);
    expect(p).toMatchObject({ ruleId: "mine", pricePerHour: 4200, label: "HOLIDAY" });
  });
  it("respects weekday filters", () => {
    // 2026-12-04 is a Friday (5)
    const r = rule({ daysOfWeek: "5,6", startMinute: 0, endMinute: 1440, pricePerHour: 9999 });
    expect(priceSlot(localToUtc("2026-12-04", 600), 60, 100, [r]).pricePerHour).toBe(9999);
    expect(priceSlot(localToUtc("2026-12-03", 600), 60, 100, [r]).pricePerHour).toBe(100);
  });
});

describe("coupons", () => {
  const base: CouponLite = { id: "c", code: "X", type: "PERCENT", value: 10, maxDiscount: 300, minAmount: 0, appliesTo: "ALL", resourceIds: "", customerTag: null, validFrom: null, validTo: null, usageLimit: null, usedCount: 0, isActive: true };
  const ctx = { subtotal: 5000, resourceType: "TURF", resourceId: "t1" };
  it("caps percent discounts", () => expect(evaluateCoupon(base, ctx)).toEqual({ discount: 300 }));
  it("enforces min amount, scope, limits, expiry and tags", () => {
    expect(evaluateCoupon({ ...base, minAmount: 6000 }, ctx)).toHaveProperty("error");
    expect(evaluateCoupon({ ...base, appliesTo: "GAMING" }, ctx)).toHaveProperty("error");
    expect(evaluateCoupon({ ...base, usageLimit: 1, usedCount: 1 }, ctx)).toHaveProperty("error");
    expect(evaluateCoupon({ ...base, validTo: new Date(Date.now() - 1000) }, ctx)).toHaveProperty("error");
    expect(evaluateCoupon({ ...base, customerTag: "VIP" }, ctx)).toHaveProperty("error");
    expect(evaluateCoupon({ ...base, customerTag: "VIP" }, { ...ctx, customerTags: ["VIP"] })).toEqual({ discount: 300 });
  });
  it("never discounts more than the subtotal", () => expect(evaluateCoupon({ ...base, type: "FIXED", value: 9000, maxDiscount: null }, ctx)).toEqual({ discount: 5000 }));
});

describe("booking status transitions", () => {
  it("allows the normal lifecycle and blocks invalid jumps", () => {
    expect(canTransition("PENDING", "CONFIRMED")).toBe(true);
    expect(canTransition("CONFIRMED", "CHECKED_IN")).toBe(true);
    expect(canTransition("CHECKED_IN", "COMPLETED")).toBe(true);
    expect(canTransition("COMPLETED", "PENDING")).toBe(false);
    expect(canTransition("REFUNDED", "CONFIRMED")).toBe(false);
  });
});

describe("notification templates", () => {
  it("renders variables and blanks unknowns", () => {
    expect(renderTemplate("Hi {{customer_name}}, {{ booking_id }} {{nope}}!", { customer_name: "Rafi", booking_id: "TF-1" })).toBe("Hi Rafi, TF-1 !");
  });
});

describe("BulkSMSBD response parsing", () => {
  it("only reports success for configured codes", () => {
    expect(parseResponse('{"response_code":202,"message_id":77}', ["202"])).toMatchObject({ ok: true, messageId: "77" });
    expect(parseResponse('{"response_code":1007,"error_message":"Balance Insufficient"}', ["202"])).toMatchObject({ ok: false, retryable: false });
    expect(parseResponse("202", [])).toMatchObject({ ok: false });
  });
});

describe("Hikvision ISAPI helpers", () => {
  it("builds RFC 2617 digest headers (known vector)", () => {
    // RFC 2617 §3.5 example
    const h = buildDigestHeader({
      username: "Mufasa", password: "Circle Of Life", method: "GET", uri: "/dir/index.html", nc: 1, cnonce: "0a4f113b",
      challenge: parseDigestChallenge('Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"'),
    });
    expect(h).toContain('response="6629fae49393a05397450978507c4ef1"');
  });
  it("parses ISAPI XML and builds search bodies", () => {
    const xml = `<DeviceInfo xmlns="http://www.hikvision.com/ver20/XMLSchema"><model>DS-7608NI</model><firmwareVersion>V4.30</firmwareVersion></DeviceInfo>`;
    expect(xmlTag(xml, "model")).toBe("DS-7608NI");
    expect(xmlBlocks("<a><searchMatchItem>1</searchMatchItem><searchMatchItem>2</searchMatchItem></a>", "searchMatchItem")).toEqual(["1", "2"]);
    const body = buildSearchXml(101, new Date("2026-12-01T12:00:00Z"), new Date("2026-12-01T13:00:00Z"), "local");
    expect(body).toContain("<trackID>101</trackID>");
    expect(body).toContain("<startTime>2026-12-01T18:00:00Z</startTime>");
    expect(isapiTime(new Date("2026-12-01T12:00:00Z"), "utc")).toBe("2026-12-01T12:00:00Z");
  });
});

describe("maps", () => {
  it("builds keyless directions URLs", () => {
    expect(googleMaps.directionsUrl({ lat: 23.8, lng: 90.4 })).toBe("https://www.google.com/maps/dir/?api=1&destination=23.8%2C90.4&travelmode=driving");
    expect(googleMaps.embedUrl({ address: "Uttara" }, null)).toContain("output=embed");
  });
});

describe("footage window", () => {
  const b = { startsAt: new Date("2026-12-01T12:00:00Z"), endsAt: new Date("2026-12-01T14:00:00Z") };
  it("applies buffers to full matches and splits halves", () => {
    expect(footageWindow(b, "FULL", { before: 5, after: 10 })).toEqual({ startsAt: new Date("2026-12-01T11:55:00Z"), endsAt: new Date("2026-12-01T14:10:00Z") });
    expect(footageWindow(b, "SECOND_HALF", { before: 5, after: 5 }).startsAt.toISOString()).toBe("2026-12-01T13:00:00.000Z");
  });
  it("rejects custom ranges outside the booking", () => {
    expect(() => footageWindow(b, "CUSTOM", { before: 5, after: 5 }, { startsAt: new Date("2026-12-01T10:00:00Z"), endsAt: new Date("2026-12-01T12:30:00Z") })).toThrow(/within your booked time/);
    expect(() => footageWindow(b, "CUSTOM", { before: 0, after: 0 }, { startsAt: new Date("2026-12-01T13:00:00Z"), endsAt: new Date("2026-12-01T12:30:00Z") })).toThrow(/after start/);
  });
});

describe("default roles", () => {
  it("never give managers credentials, roles or settings access", () => {
    const m = DEFAULT_ROLES.find((r) => r.key === "manager")!;
    for (const p of ["integrations.manage", "cctv.devices", "staff.manage", "settings.manage", "reports.financial"]) expect(m.permissions).not.toContain(p);
  });
});
