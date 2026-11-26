/** All amounts are whole BDT (taka). */
export function formatBDT(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  // South Asian digit grouping: 1,23,456
  return `${sign}৳${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

export function percentOf(amount: number, pct: number): number {
  return Math.round((amount * pct) / 100);
}
