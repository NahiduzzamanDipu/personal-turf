"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { api, errorMessage } from "@/lib/client";
import { formatBDT } from "@/lib/money";
import { formatDateTime } from "@/lib/time";

type P = { id: string; amount: number; method: string; trx: string | null; code: string; bookingId: string; customer: string; phone: string; at: string };
type R = { id: string; amount: number; method: string; code: string; bookingId: string; customer: string };

export function PaymentQueue({ pending, refunds }: { pending: P[]; refunds: R[] }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (key: string, url: string, body: object, msg: string) => {
    setBusy(key);
    try {
      await api(url, { body });
      toast.success(msg);
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  if (!pending.length && !refunds.length) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {pending.length > 0 && (
        <Card className="border-warn/30 p-4">
          <p className="mb-3 font-semibold text-warn">Verify mobile payments ({pending.length})</p>
          <ul className="divide-y divide-line/60">
            {pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div><p className="font-medium">{formatBDT(p.amount)} · {p.method} · <span className="font-mono">{p.trx}</span></p><p className="text-xs text-muted">{p.customer} {p.phone} · <Link href={`/admin/bookings/${p.bookingId}`} className="text-neon">{p.code}</Link> · {formatDateTime(new Date(p.at))}</p></div>
                <div className="flex gap-2">
                  <Button size="sm" loading={busy === `a${p.id}`} onClick={() => act(`a${p.id}`, `/api/v1/admin/payments/${p.id}/verify`, { approve: true }, "Payment verified")}>Verify</Button>
                  <Button size="sm" variant="danger" loading={busy === `r${p.id}`} onClick={() => act(`r${p.id}`, `/api/v1/admin/payments/${p.id}/verify`, { approve: false }, "Marked as failed")}>Reject</Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {refunds.length > 0 && (
        <Card className="p-4">
          <p className="mb-3 font-semibold">Refunds to pay out ({refunds.length})</p>
          <ul className="divide-y divide-line/60">
            {refunds.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                <div><p className="font-medium">{formatBDT(r.amount)} · {r.method}</p><p className="text-xs text-muted">{r.customer} · <Link href={`/admin/bookings/${r.bookingId}`} className="text-neon">{r.code}</Link></p></div>
                <Button size="sm" loading={busy === `f${r.id}`} onClick={() => act(`f${r.id}`, `/api/v1/admin/refunds/${r.id}/complete`, {}, "Refund completed")}>Mark paid</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
