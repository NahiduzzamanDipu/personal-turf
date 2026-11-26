"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trophy } from "lucide-react";
import { Badge, Button, EmptyState } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { api, errorMessage } from "@/lib/client";
import { formatBDT } from "@/lib/money";
import { formatDateTime } from "@/lib/time";

type Row = { id: string; event: string; fee: number; name: string; phone: string; team: string | null; members: string | null; status: string; paid: number; at: string };

export function Registrations({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const set = async (id: string, body: object, msg: string) => {
    setBusy(id);
    try {
      await api(`/api/v1/admin/registrations/${id}`, { method: "PATCH", body });
      toast.success(msg);
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  if (!rows.length) return <EmptyState icon={<Trophy className="h-5 w-5" />} title="No registrations yet" />;
  return (
    <div className="card divide-y divide-line/60">
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <div className="min-w-0">
            <p className="font-medium">{r.team ? `${r.team} · ` : ""}{r.name} <span className="text-muted">{r.phone}</span></p>
            <p className="text-xs text-muted">{r.event} · {formatDateTime(new Date(r.at))} · paid {formatBDT(r.paid)} / {formatBDT(r.fee)}</p>
            {r.members && <p className="mt-1 whitespace-pre-line text-xs text-muted">{r.members}</p>}
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={r.status === "CONFIRMED" ? "green" : r.status === "CANCELLED" ? "red" : "orange"}>{r.status.toLowerCase()}</Badge>
            {r.status !== "CONFIRMED" && <Button size="sm" loading={busy === r.id} onClick={() => set(r.id, { status: "CONFIRMED", amountPaid: r.fee }, "Registration confirmed (fee marked paid)")}>Confirm + paid</Button>}
            {r.status !== "CANCELLED" && <Button size="sm" variant="ghost" onClick={() => set(r.id, { status: "CANCELLED" }, "Registration cancelled")}>Cancel</Button>}
          </div>
        </div>
      ))}
    </div>
  );
}
