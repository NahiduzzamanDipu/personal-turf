/* eslint-disable no-console */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ALL_PERMISSIONS, DEFAULT_ROLES, PERMISSIONS } from "../src/lib/permissions";
import { INTEGRATIONS } from "../src/integrations/registry";

const db = new PrismaClient();
const J = (v: unknown) => JSON.stringify(v);

async function main() {
  // ── Roles & permissions ──
  for (const key of ALL_PERMISSIONS) {
    const [group, label] = PERMISSIONS[key];
    await db.permission.upsert({ where: { key }, create: { key, group, label }, update: { group, label } });
  }
  const perms = await db.permission.findMany();
  const permId = new Map(perms.map((p) => [p.key, p.id]));
  for (const r of DEFAULT_ROLES) {
    const role = await db.role.upsert({ where: { key: r.key }, create: { key: r.key, name: r.name, description: r.description, isSystem: true }, update: { name: r.name, description: r.description } });
    const existing = await db.rolePermission.count({ where: { roleId: role.id } });
    if (!existing) for (const p of r.permissions) await db.rolePermission.create({ data: { roleId: role.id, permissionId: permId.get(p)! } });
  }

  // ── Super admin (credentials from env; see .env.example) ──
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? "admin@turf.test").toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword) throw new Error("Set SEED_ADMIN_PASSWORD in .env before seeding");
  const superRole = await db.role.findUniqueOrThrow({ where: { key: "super_admin" } });
  await db.user.upsert({ where: { email: adminEmail }, create: { name: "Super Admin", email: adminEmail, passwordHash: await bcrypt.hash(adminPassword, 12), roleId: superRole.id }, update: {} });
  if (process.env.SEED_MANAGER_PASSWORD) {
    const managerRole = await db.role.findUniqueOrThrow({ where: { key: "manager" } });
    await db.user.upsert({ where: { email: "manager@turf.test" }, create: { name: "Floor Manager", email: "manager@turf.test", passwordHash: await bcrypt.hash(process.env.SEED_MANAGER_PASSWORD, 12), roleId: managerRole.id }, update: {} });
  }

  if (await db.facility.count()) {
    console.log("Content already seeded — roles and admin ensured.");
    return;
  }

  // ── Session categories (admin-editable) ──
  const sessions = [
    { key: "morning", name: "Morning", nameBn: "সকাল", startMinute: 360, endMinute: 720, sortOrder: 1 },
    { key: "evening", name: "Evening", nameBn: "বিকেল", startMinute: 720, endMinute: 1080, sortOrder: 2 },
    { key: "night", name: "Night", nameBn: "রাত", startMinute: 1080, endMinute: 1440, sortOrder: 3 },
    { key: "midnight", name: "Midnight", nameBn: "মধ্যরাত", startMinute: 0, endMinute: 360, sortOrder: 4 },
  ];
  for (const s of sessions) await db.sessionCategory.create({ data: s });

  // ── Facilities ──
  const turfA = await db.facility.create({
    data: {
      slug: "arena-main", name: "Arena Main Turf", kind: "TURF", isBookable: true, sortOrder: 1,
      description: "Our flagship 7-a-side pitch with FIFA-grade artificial grass, shock-pad underlay and full LED floodlighting.",
      sportTypes: "Football,Cricket", dimensions: "180 ft × 90 ft", surface: "50 mm FIFA Quality artificial grass", capacity: 14,
      images: J(["/media/turf-night.svg"]), hourlyPrice: 2500, openMinute: 360, closeMinute: 120, slotMinutes: 60, minSlots: 1, maxSlots: 4, depositPercent: 30, cancelHoursBefore: 12,
    },
  });
  const turfB = await db.facility.create({
    data: {
      slug: "arena-five", name: "Five-a-side Cage", kind: "TURF", isBookable: true, sortOrder: 2,
      description: "Enclosed 5-a-side cage with rebound netting — fast, high-tempo games.",
      sportTypes: "Football,Futsal", dimensions: "120 ft × 60 ft", surface: "40 mm artificial grass", capacity: 10,
      images: J(["/media/turf-day.svg"]), hourlyPrice: 1800, openMinute: 360, closeMinute: 1440, slotMinutes: 60, minSlots: 1, maxSlots: 3, depositPercent: 30, cancelHoursBefore: 6,
    },
  });
  await db.facility.create({
    data: {
      slug: "box-cricket", name: "Box Cricket Lane", kind: "COURT", isBookable: true, sortOrder: 3,
      description: "Netted box-cricket lane with bowling machine on request.", sportTypes: "Cricket", dimensions: "90 ft × 40 ft", surface: "Artificial turf", capacity: 12,
      images: J(["/media/turf-day.svg"]), hourlyPrice: 1500, openMinute: 420, closeMinute: 1380, slotMinutes: 90, bufferMinutes: 15, minSlots: 1, maxSlots: 2, depositPercent: 20,
    },
  });
  const amenities = [
    ["gaming-zone", "Gaming Zone", "GAMING_ZONE", "PS5 stations, racing simulators, VR and gaming PCs.", "gamepad"],
    ["waiting-lounge", "Players' Lounge", "AMENITY", "Air-conditioned lounge with live match screens and refreshments.", "sofa"],
    ["parking", "Secure Parking", "AMENITY", "Parking for 20 cars and 40 bikes with CCTV coverage.", "car"],
    ["washrooms", "Washrooms & Showers", "AMENITY", "Separate clean washrooms with hot showers.", "shower"],
    ["lockers", "Lockers & Changing Rooms", "AMENITY", "Digital-lock lockers and changing rooms.", "lock"],
    ["first-aid", "First Aid", "AMENITY", "Trained staff and first-aid kit on site at all times.", "cross"],
  ] as const;
  for (const [slug, name, kind, description, icon] of amenities) await db.facility.create({ data: { slug, name, kind, description, icon, isBookable: false } });

  // ── Pricing rules (configurable in Admin → Pricing) ──
  const rules = [
    { name: "Peak evenings", label: "PEAK", resourceType: "TURF", daysOfWeek: "0,1,2,3,4,5,6", startMinute: 1080, endMinute: 1380, pricePerHour: 3200, priority: 10, resourceId: turfA.id },
    { name: "Peak evenings", label: "PEAK", resourceType: "TURF", daysOfWeek: "0,1,2,3,4,5,6", startMinute: 1080, endMinute: 1380, pricePerHour: 2300, priority: 10, resourceId: turfB.id },
    { name: "Weekend (Fri–Sat)", label: "WEEKEND", resourceType: "TURF", daysOfWeek: "5,6", startMinute: 0, endMinute: 1440, pricePerHour: 3000, priority: 5, resourceId: turfA.id },
    { name: "Early-bird off-peak", label: "OFF_PEAK", resourceType: "TURF", daysOfWeek: "0,1,2,3,4", startMinute: 360, endMinute: 600, pricePerHour: 1800, priority: 8, resourceId: turfA.id },
    { name: "Midnight", label: "OFF_PEAK", resourceType: "TURF", daysOfWeek: "0,1,2,3,4,5,6", startMinute: 0, endMinute: 360, pricePerHour: 2000, priority: 8, resourceId: null },
    { name: "Gaming weekend", label: "WEEKEND", resourceType: "GAMING", daysOfWeek: "5,6", startMinute: 0, endMinute: 1440, pricePerHour: 0, priority: -1, resourceId: null },
  ];
  for (const r of rules) if (r.pricePerHour > 0) await db.priceRule.create({ data: r });

  // ── Gaming ──
  const cats = [
    ["playstation", "PlayStation", "gamepad"], ["racing", "Racing Simulator", "steering"], ["pc", "PC Gaming", "monitor"], ["vr", "VR Gaming", "glasses"],
  ] as const;
  const catId: Record<string, string> = {};
  for (const [i, [slug, name, icon]] of cats.entries()) catId[slug] = (await db.gameCategory.create({ data: { slug, name, icon, sortOrder: i } })).id;

  const setups = [
    { slug: "ps5-01", name: "PS5 Station 01", platformType: "PS5", display: '65" 4K HDR TV', controllers: 4, hourlyPrice: 300, accessories: "DualSense ×4, Pulse 3D headset" },
    { slug: "ps5-02", name: "PS5 Station 02", platformType: "PS5", display: '55" 4K TV', controllers: 2, hourlyPrice: 250, accessories: "DualSense ×2" },
    { slug: "ps5-03", name: "PS5 Station 03", platformType: "PS5", display: '55" 4K TV', controllers: 2, hourlyPrice: 250, accessories: "DualSense ×2" },
    { slug: "sim-01", name: "Racing Simulator 01", platformType: "RACING_SIM", display: 'Triple 32" curved', controllers: 1, hourlyPrice: 600, accessories: "Direct-drive wheel, load-cell pedals, bucket seat" },
    { slug: "pc-01", name: "Gaming PC 01", platformType: "PC", display: '27" 240 Hz', controllers: 1, hourlyPrice: 200, accessories: "Mechanical keyboard, 8K-polling mouse, headset" },
    { slug: "vr-01", name: "VR Bay 01", platformType: "VR", display: "Meta Quest 3", controllers: 2, hourlyPrice: 500, accessories: "Play area 3 × 3 m" },
  ];
  const setupId: Record<string, string> = {};
  for (const [i, s] of setups.entries()) setupId[s.slug] = (await db.gamingSetup.create({ data: { ...s, sortOrder: i, images: J(["/media/gaming.svg"]) } })).id;

  const games = [
    { slug: "ea-fc", name: "EA SPORTS FC", cat: "playstation", platform: "PS5", minPlayers: 1, maxPlayers: 4, setups: ["ps5-01", "ps5-02", "ps5-03"], description: "The world's game. Quick matches, tournaments and co-op." },
    { slug: "tekken-8", name: "Tekken 8", cat: "playstation", platform: "PS5", minPlayers: 1, maxPlayers: 2, setups: ["ps5-01", "ps5-02"], description: "Head-to-head fighting.", ageRating: "13+" },
    { slug: "gt7", name: "Gran Turismo 7", cat: "racing", platform: "PS5 + Rig", minPlayers: 1, maxPlayers: 1, setups: ["sim-01"], description: "Real-driving simulator on a direct-drive rig.", hourlyRate: 700 },
    { slug: "valorant", name: "Valorant", cat: "pc", platform: "PC", minPlayers: 1, maxPlayers: 1, setups: ["pc-01"], description: "Tactical 5v5 shooter.", ageRating: "16+" },
    { slug: "beat-saber", name: "Beat Saber", cat: "vr", platform: "Meta Quest 3", minPlayers: 1, maxPlayers: 1, setups: ["vr-01"], description: "Rhythm game — slash the beats.", requirements: "Minimum age 10. Wear comfortable clothes." },
  ];
  for (const g of games) {
    await db.game.create({
      data: {
        slug: g.slug, name: g.name, categoryId: catId[g.cat], platform: g.platform, minPlayers: g.minPlayers, maxPlayers: g.maxPlayers, description: g.description,
        ageRating: g.ageRating, requirements: g.requirements, hourlyRate: g.hourlyRate, coverUrl: "/media/gaming.svg",
        setups: { create: g.setups.map((s) => ({ setupId: setupId[s] })) },
      },
    });
  }
  for (const [i, s] of ["ps5-01", "ps5-02", "ps5-03"].entries()) {
    await db.gamingEquipment.create({ data: { name: `DualSense controller ${i * 2 + 1}`, type: "CONTROLLER", setupId: setupId[s] } });
    await db.gamingEquipment.create({ data: { name: `DualSense controller ${i * 2 + 2}`, type: "CONTROLLER", setupId: setupId[s] } });
  }

  // ── Offers, coupons, packages ──
  await db.coupon.create({ data: { code: "WELCOME10", description: "10% off your first booking", type: "PERCENT", value: 10, maxDiscount: 500, perCustomerLimit: 1 } });
  await db.coupon.create({ data: { code: "MORNING300", description: "৳300 off morning turf bookings over ৳2000", type: "FIXED", value: 300, minAmount: 2000, appliesTo: "TURF" } });
  await db.coupon.create({ data: { code: "VIPGAME", description: "20% off gaming for VIP members", type: "PERCENT", value: 20, appliesTo: "GAMING", customerTag: "VIP" } });
  await db.offer.create({ data: { title: "Early-bird football", description: "Weekday mornings from ৳1,800/hr on the Main Turf.", badge: "Off-peak" } });
  await db.offer.create({ data: { title: "First booking? 10% off", description: "Use code WELCOME10 at checkout.", badge: "New players", couponCode: "WELCOME10" } });
  await db.package.create({ data: { name: "Team Season Pass", type: "TURF", description: "10 hours on any turf, valid for 60 days", hours: 10, price: 22000, validityDays: 60 } });
  await db.package.create({ data: { name: "Gamer 5-Pack", type: "GAMING", description: "5 hours on any PS5 station", hours: 5, price: 1100, validityDays: 30 } });
  await db.package.create({ data: { name: "Match + Chill Bundle", type: "BUNDLE", description: "1 hr turf + 1 hr PS5 for the squad", hours: 2, price: 2900, validityDays: 14 } });

  // ── Events ──
  const in10 = new Date(Date.now() + 10 * 86400_000);
  in10.setUTCHours(10, 0, 0, 0);
  await db.event.create({ data: { slug: "winter-7s-cup", title: "Winter 7s Cup", type: "FOOTBALL_TOURNAMENT", description: "Sixteen teams, one night, floodlit knockout football.", startsAt: in10, endsAt: new Date(in10.getTime() + 8 * 3600_000), registrationDeadline: new Date(in10.getTime() - 2 * 86400_000), fee: 6000, participantLimit: 16, teamBased: true, teamSize: 9, rules: "7-a-side, rolling subs, 2 × 12 min.", prizes: "Champions ৳50,000 · Runners-up ৳20,000", status: "OPEN", coverUrl: "/media/turf-night.svg" } });
  const in17 = new Date(in10.getTime() + 7 * 86400_000);
  await db.event.create({ data: { slug: "fc-showdown", title: "FC Showdown — PS5", type: "GAMING_TOURNAMENT", description: "1v1 EA SPORTS FC bracket. Bring your own controller or use ours.", startsAt: in17, endsAt: new Date(in17.getTime() + 6 * 3600_000), fee: 500, participantLimit: 32, status: "OPEN", coverUrl: "/media/gaming.svg", prizes: "Winner ৳10,000 + 10 hr gaming pass" } });

  // ── Content ──
  const gallery = [
    ["Floodlit main turf", "TURF", "/media/turf-night.svg"], ["Five-a-side cage", "TURF", "/media/turf-day.svg"], ["Gaming zone", "GAMING", "/media/gaming.svg"],
    ["Racing rig", "GAMING", "/media/gaming.svg"], ["Tournament night", "EVENTS", "/media/turf-night.svg"], ["Players' lounge", "FACILITY", "/media/turf-day.svg"],
  ];
  for (const [i, [title, category, url]] of gallery.entries()) await db.galleryItem.create({ data: { title, category, url, alt: title, sortOrder: i } });
  const faqs = [
    ["BOOKING", "Do I need an account to book?", "No. Book as a guest with your mobile number. Create an account to see your history and request match footage."],
    ["BOOKING", "How long is my slot held while I check out?", "Selected slots are locked for you for a few minutes while you complete the booking, so nobody else can take them."],
    ["BOOKING", "Can I cancel or reschedule?", "Yes, up to the cancellation deadline shown on your booking (usually 12 hours before for turf, 2 hours for gaming)."],
    ["GENERAL", "Which payment methods do you accept?", "Cash at the venue, bKash, Nagad, Rocket and bank transfer. Some slots require an advance."],
    ["GENERAL", "Can I get a video of my match?", "Yes. After your match, open the booking in your account and tap Request Match Footage."],
    ["GAMING", "Can I bring my own controller?", "Yes, DualSense and Xbox controllers are welcome on PS5 and PC stations."],
    ["GAMING", "Is there an age limit for VR?", "VR is recommended for ages 10 and above."],
  ];
  for (const [i, [scope, question, answer]] of faqs.entries()) await db.faq.create({ data: { scope, question, answer, sortOrder: i } });
  const reviews = [
    ["Rakib H.", 5, "Best turf in Uttara. Lights are bright, grass is great and booking took 30 seconds."],
    ["Nusrat J.", 5, "Booked the PS5 station for my brother's birthday — staff were super helpful."],
    ["Tanvir A.", 4, "Love that I can get the match video afterwards. Parking can get busy on Fridays."],
  ] as const;
  for (const [name, rating, text] of reviews) await db.review.create({ data: { name, rating, text, isPublished: true } });

  // ── Notification templates ──
  const sms: [string, string][] = [
    ["booking.received", "Hi {{customer_name}}, we received your booking {{booking_id}} for {{turf_name}}{{gaming_setup}} on {{date}}, {{start_time}}-{{end_time}}. Total {{price}}. We'll confirm shortly. -{{business_name}}"],
    ["booking.confirmed", "Confirmed! {{booking_id}} · {{turf_name}} · {{date}} {{start_time}}-{{end_time}}. Due: {{due_amount}}. {{venue_address}} -{{business_name}}"],
    ["booking.rejected", "Sorry {{customer_name}}, booking {{booking_id}} could not be accepted. Call {{contact_number}} for help. -{{business_name}}"],
    ["booking.cancelled", "Booking {{booking_id}} on {{date}} {{start_time}} has been cancelled. -{{business_name}}"],
    ["booking.rescheduled", "Booking {{booking_id}} moved to {{date}}, {{start_time}}-{{end_time}}. -{{business_name}}"],
    ["booking.reminder", "Reminder: {{turf_name}} today at {{start_time}} ({{booking_id}}). See you on the pitch! -{{business_name}}"],
    ["payment.received", "Payment received for {{booking_id}}. Paid {{paid_amount}}. Thank you! -{{business_name}}"],
    ["payment.partial", "We received {{paid_amount}} for {{booking_id}}. Remaining due: {{due_amount}}. -{{business_name}}"],
    ["payment.reminder", "Advance payment pending for {{booking_id}} ({{due_amount}} due). Please pay to keep your slot. -{{business_name}}"],
    ["refund.completed", "Refund processed for {{booking_id}}. -{{business_name}}"],
    ["gaming.confirmed", "Game on! {{booking_id}} · {{gaming_setup}} {{game_name}} · {{date}} {{start_time}}-{{end_time}}. -{{business_name}}"],
    ["gaming.reminder", "Your gaming session on {{gaming_setup}} starts at {{start_time}} today ({{booking_id}}). -{{business_name}}"],
    ["event.registered", "Hi {{customer_name}}, you're registered for {{extra}} on {{date}}. -{{business_name}}"],
    ["footage.received", "We got your footage request for {{booking_id}}. We'll SMS you when it's ready. -{{business_name}}"],
    ["footage.ready", "Your match video for {{booking_id}} is ready: {{link}} (link expires soon) -{{business_name}}"],
    ["footage.rejected", "Your footage request for {{booking_id}} could not be fulfilled. {{extra}} -{{business_name}}"],
    ["admin.new_booking", "New booking {{booking_id}}: {{customer_name}} · {{turf_name}}{{gaming_setup}} · {{date}} {{start_time}} · {{price}}"],
    ["admin.alert", "[{{business_name}}] {{extra}}"],
    ["promo.offer", "{{extra}} -{{business_name}} (Reply STOP to opt out)"],
  ];
  for (const [event, body] of sms) await db.notificationTemplate.create({ data: { event, channel: "SMS", body, isEnabled: event !== "promo.offer" } });
  for (const event of ["booking.confirmed", "booking.cancelled", "footage.ready", "payment.received"]) {
    await db.notificationTemplate.create({ data: { event, channel: "IN_APP", subject: "Booking {{booking_id}}", body: "{{booking_status}} · {{date}} {{start_time}}" } });
  }
  await db.notificationTemplate.create({ data: { event: "admin.new_booking", channel: "IN_APP", subject: "New booking {{booking_id}}", body: "{{customer_name}} · {{turf_name}}{{gaming_setup}} · {{date}} {{start_time}}" } });
  await db.notificationTemplate.create({ data: { event: "booking.confirmed", channel: "EMAIL", subject: "Your booking {{booking_id}} is confirmed", body: "Hi {{customer_name}},\n\nYour booking at {{turf_name}}{{gaming_setup}} on {{date}} from {{start_time}} to {{end_time}} is confirmed.\nTotal: {{price}} · Due: {{due_amount}}\n\n{{venue_address}}\n{{business_name}}" } });

  // ── Integrations rows ──
  for (const d of INTEGRATIONS) {
    await db.integration.upsert({ where: { key: d.key }, create: { key: d.key, name: d.name, provider: d.provider, category: d.category, isEnabled: ["payment.manual", "maps.google", "webhooks"].includes(d.key), status: ["payment.manual", "maps.google", "webhooks"].includes(d.key) ? "OK" : "UNCONFIGURED" }, update: {} });
  }

  console.log("Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
