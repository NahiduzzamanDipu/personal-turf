export const BOOKING_STATUSES = [
  "PENDING",
  "AWAITING_PAYMENT",
  "CONFIRMED",
  "RESERVED",
  "CHECKED_IN",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
  "NO_SHOW",
  "REFUND_PENDING",
  "REFUNDED",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const STATUS_LABEL: Record<BookingStatus, string> = {
  PENDING: "Pending",
  AWAITING_PAYMENT: "Awaiting Payment",
  CONFIRMED: "Confirmed",
  RESERVED: "Reserved",
  CHECKED_IN: "Checked In",
  IN_PROGRESS: "In Progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  REJECTED: "Rejected",
  NO_SHOW: "No Show",
  REFUND_PENDING: "Refund Pending",
  REFUNDED: "Refunded",
};

/** Allowed transitions. Override per deployment via Setting "booking.transitions" if needed. */
export const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  PENDING: ["AWAITING_PAYMENT", "CONFIRMED", "RESERVED", "REJECTED", "CANCELLED"],
  AWAITING_PAYMENT: ["CONFIRMED", "RESERVED", "CANCELLED", "REJECTED"],
  RESERVED: ["CONFIRMED", "CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CONFIRMED: ["CHECKED_IN", "CANCELLED", "NO_SHOW", "RESERVED"],
  CHECKED_IN: ["IN_PROGRESS", "COMPLETED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: ["REFUND_PENDING"],
  CANCELLED: ["REFUND_PENDING"],
  REJECTED: ["REFUND_PENDING"],
  NO_SHOW: ["REFUND_PENDING"],
  REFUND_PENDING: ["REFUNDED"],
  REFUNDED: [],
};

/** Statuses that keep the slot occupied. */
export const ACTIVE_STATUSES: BookingStatus[] = ["PENDING", "AWAITING_PAYMENT", "CONFIRMED", "RESERVED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"];
/** Statuses whose occupancy is released. */
export const RELEASING_STATUSES: BookingStatus[] = ["CANCELLED", "REJECTED"];
/** Shown as "pending" (orange) on the public calendar. */
export const PENDING_STATUSES: BookingStatus[] = ["PENDING", "AWAITING_PAYMENT"];

export function canTransition(from: string, to: string): boolean {
  return (TRANSITIONS[from as BookingStatus] ?? []).includes(to as BookingStatus);
}

export function statusTone(s: string): "green" | "red" | "orange" | "gray" | "blue" | "neon" {
  switch (s) {
    case "CONFIRMED":
    case "RESERVED":
      return "green";
    case "CHECKED_IN":
    case "IN_PROGRESS":
      return "blue";
    case "COMPLETED":
      return "neon";
    case "PENDING":
    case "AWAITING_PAYMENT":
    case "REFUND_PENDING":
      return "orange";
    case "CANCELLED":
    case "REJECTED":
    case "NO_SHOW":
      return "red";
    default:
      return "gray";
  }
}
