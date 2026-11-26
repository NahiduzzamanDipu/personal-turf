import { z } from "zod";

export const resourceType = z.enum(["TURF", "GAMING"]);
export const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");
const slotStarts = z.array(z.string().datetime()).min(1, "Select at least one slot").max(24);

export const holdSchema = z.object({ type: resourceType, resourceId: z.string().min(1), date: localDate, slotStarts, previousToken: z.string().max(64).nullish() });

export const quoteSchema = z.object({
  type: resourceType,
  resourceId: z.string().min(1),
  date: localDate,
  slotStarts,
  couponCode: z.string().max(40).nullish(),
  phone: z.string().max(20).nullish(),
  gameId: z.string().nullish(),
});

export const customerSchema = z.object({
  name: z.string().trim().min(2, "Please enter your name").max(80),
  phone: z.string().trim().min(10, "Please enter a valid mobile number").max(20),
  email: z.string().trim().email("Invalid email").max(120).optional().or(z.literal("")),
});

export const bookingSchema = z.object({
  type: resourceType,
  resourceId: z.string().min(1),
  date: localDate,
  slotStarts,
  gameId: z.string().nullish(),
  players: z.number().int().min(1).max(30).nullish(),
  couponCode: z.string().max(40).nullish(),
  customer: customerSchema,
  paymentMethod: z.string().min(2).max(20),
  paymentReference: z.string().trim().max(64).nullish(),
  customerNote: z.string().trim().max(500).nullish(),
  holdToken: z.string().max(64).nullish(),
  // staff-only
  source: z.enum(["WEB", "ADMIN", "PHONE", "WALK_IN", "API"]).optional(),
  initialStatus: z.enum(["PENDING", "CONFIRMED", "RESERVED"]).optional(),
});

export const loginSchema = z.object({ identifier: z.string().trim().min(3).max(120), password: z.string().min(1).max(200) });
export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(10).max(20),
  email: z.string().trim().email().max(120).optional().or(z.literal("")),
  password: z.string().min(8).max(200),
});
