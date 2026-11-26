/** Normalize Bangladesh mobile numbers to +8801XXXXXXXXX. Returns null if invalid. */
export function normalizeBdPhone(input: string): string | null {
  const digits = input.replace(/[^\d]/g, "");
  let local: string;
  if (digits.startsWith("880")) local = digits.slice(3);
  else if (digits.startsWith("0")) local = digits.slice(1);
  else local = digits;
  if (!/^1[3-9]\d{8}$/.test(local)) return null;
  return `+880${local}`;
}

/** 8801XXXXXXXXX (no plus) — the format BD SMS gateways commonly expect. */
export function toMsisdn(phone: string): string {
  return phone.replace(/^\+/, "");
}

export function maskPhone(phone: string): string {
  return phone.length > 6 ? `${phone.slice(0, 7)}••••${phone.slice(-3)}` : phone;
}
