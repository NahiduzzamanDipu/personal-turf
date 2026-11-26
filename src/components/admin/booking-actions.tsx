"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Check, CreditCard, Printer, RotateCcw, StickyNote, X } from "lucide-react";
import { Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { Sheet, useToast } from "@/components/ui/client";
import { api, errorMessage } from "@/lib/client";
import { formatBDT } from "@/lib/money";
import { addDays, dayNumber, monthShort, todayLocal, weekdayShort } from "@/lib/time";
import { SlotGrid, toggleConsecutive, type UISlot } from "@/components/booking/slot-picker";
import { cn } from "@/components/ui";

const STATUS_ACTION: Record<string, { label: string; tone: "primary" | "secondary" | "danger" }> = {
  CONFIRMED: { label: "Confirm", tone: "primary" },
  RESERVED: { label: "Mark reserved", tone: "secondary" },
  AWAITING_PAYMENT: { label: "Await payment", tone: "secondary" },
  CHECKED_IN: { label: "Check in (arrived)", tone: "primary" },
  IN_PROGRESS: { label: "Start session", tone: "secondary" },
  COMPLETED: { label: "Mark completed", tone: "primary" },
  NO_SHOW: { label: "No show", tone: "danger" },
  CANCELLED: { label: "Cancel", tone: "danger" },
  REJECTED: { label: "Reject", tone: "danger" },
  REFUND_PENDING: { label: "Refund pending", tone: "secondary" },
  REFUNDED: { label: "Mark refunded", tone: "secondary" },
};
const METHODS = ["CASH", "BKASH", "NAGAD", "ROCKET", "BANK", "CARD", "OTHER"];

export function BookingActions(props: {
  id: string;
  type: string;
  resourceId: string;
  slotCount: number;
  transitions: string[];
  due: number;
  refundable: number;
  internalNote: string | null;
  perms: { status: boolean; pay: boolean; refund: boolean; edit: boolean };
  pendingPayments: { id: string; amount: number; method: string; transactionId: string | null }[];
  pendingRefunds: { id: string; amount: number; method: string }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [statusTo, setStatusTo] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [pay, setPay] = useState({ amount: String(props.due), method: "CASH", transactionId: "", note: "" });
  const [refOpen, setRefOpen] = useState(false);
  const [ref, setRef] = useState({ amount: String(props.refundable), method: "CASH", reason: "", complete: true });
  const [notes, setNotes] = useState(props.internalNote ?? "");
  const [resOpen, setResOpen] = useState(false);

  const run = async (key: string, fn: () => Promise<unknown>, msg: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(msg);
      router.refresh();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const doStatus = async (to: string) => {
    const ok = await run(`s-${to}`, () => api(`/api/v1/admin/bookings/${props.id}/status`, { body: { to, note: note || undefined } }), `Status changed to ${to.replace(/_/g, " ").toLowerCase()}`);
    if (ok) {
      setStatusTo(null);
      setNote("");
    }
  };

  const needsNote = (s: string) => ["CANCELLED", "REJECTED", "NO_SHOW"].includes(s);

  return (
    <div className="space-y-4">
      {props.perms.status && props.transitions.length > 0 && (
        <Card className="p-4">
          <p className="mb-3 text-sm font-semibold">Update status</p>
          <div className="grid grid-cols-2 gap-2">
            {props.transitions.map((t) => (
              <Button key={t} size="sm" variant={STATUS_ACTION[t]?.tone ?? "secondary"} loading={busy === `s-${t}`} onClick={() => (needsNote(t) ? setStatusTo(t) : doStatus(t))}>
                {t === "CONFIRMED" || t === "CHECKED_IN" || t === "COMPLETED" ? <Check className="h-4 w-4" /> : needsNote(t) ? <X className="h-4 w-4" /> : null}
                {STATUS_ACTION[t]?.label ?? t}
              </Button>
            ))}
          </div>
        </Card>
      )}

      <Card className="grid grid-cols-2 gap-2 p-4">
        {props.perms.pay && props.due > 0 && <Button size="sm" onClick={() => setPayOpen(true)}><CreditCard className="h-4 w-4" /> Record payment</Button>}
        {props.perms.refund && props.refundable > 0 && <Button size="sm" variant="secondary" onClick={() => setRefOpen(true)}><RotateCcw className="h-4 w-4" /> Refund</Button>}
        {props.perms.edit && <Button size="sm" variant="secondary" onClick={() => setResOpen(true)}><CalendarClock className="h-4 w-4" /> Reschedule</Button>}
        <Button size="sm" variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print receipt</Button>
      </Card>

      {props.pendingPayments.length > 0 && props.perms.pay && (
        <Card className="space-y-3 border-warn/30 p-4">
          <p className="text-sm font-semibold text-warn">Payments awaiting verification</p>
          {props.pendingPayments.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{formatBDT(p.amount)} via {p.method} · <span className="font-mono">{p.transactionId}</span></span>
              <div className="flex gap-2">
                <Button size="sm" loading={busy === `v-${p.id}`} onClick={() => run(`v-${p.id}`, () => api(`/api/v1/admin/payments/${p.id}/verify`, { body: { approve: true } }), "Payment verified")}>Verify</Button>
                <Button size="sm" variant="danger" loading={busy === `r-${p.id}`} onClick={() => run(`r-${p.id}`, () => api(`/api/v1/admin/payments/${p.id}/verify`, { body: { approve: false } }), "Payment rejected")}>Reject</Button>
              </div>
            </div>
          ))}
        </Card>
      )}
      {props.pendingRefunds.length > 0 && props.perms.refund && (
        <Card className="space-y-3 p-4">
          <p className="text-sm font-semibold">Pending refunds</p>
          {props.pendingRefunds.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2 text-sm">
              <span>{formatBDT(r.amount)} via {r.method}</span>
              <Button size="sm" loading={busy === `rf-${r.id}`} onClick={() => run(`rf-${r.id}`, () => api(`/api/v1/admin/refunds/${r.id}/complete`, { body: {} }), "Refund completed")}>Mark paid out</Button>
            </div>
          ))}
        </Card>
      )}

      {props.perms.edit && (
        <Card className="p-4">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><StickyNote className="h-4 w-4" /> Internal note</p>
          <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Visible to staff only" />
          <Button size="sm" variant="secondary" className="mt-2" loading={busy === "notes"} disabled={notes === (props.internalNote ?? "")} onClick={() => run("notes", () => api(`/api/v1/admin/bookings/${props.id}`, { method: "PATCH", body: { internalNote: notes || null } }), "Note saved")}>Save note</Button>
        </Card>
      )}

      <Sheet open={!!statusTo} onClose={() => setStatusTo(null)} title={`${STATUS_ACTION[statusTo ?? ""]?.label ?? ""} booking`} footer={<Button className="w-full" variant="danger" loading={!!busy} onClick={() => statusTo && doStatus(statusTo)}>Confirm</Button>}>
        <Field label="Reason (sent to the customer where relevant)"><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {statusTo === "CANCELLED" && <p className="mt-3 text-sm text-muted">The slots are released immediately. Paid amounts can be refunded from the Refund action.</p>}
      </Sheet>

      <Sheet open={payOpen} onClose={() => setPayOpen(false)} title="Record payment" footer={<Button className="w-full" loading={busy === "pay"} onClick={async () => { if (await run("pay", () => api(`/api/v1/admin/bookings/${props.id}/payments`, { body: { amount: Number(pay.amount), method: pay.method, transactionId: pay.transactionId || undefined, note: pay.note || undefined } }), "Payment recorded")) setPayOpen(false); }}>Save payment</Button>}>
        <div className="grid gap-3">
          <Field label={`Amount (due ${formatBDT(props.due)})`}><Input type="number" inputMode="numeric" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label="Method"><Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{METHODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
          {pay.method !== "CASH" && <Field label="Transaction ID"><Input value={pay.transactionId} onChange={(e) => setPay({ ...pay, transactionId: e.target.value })} /></Field>}
          <Field label="Note"><Input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></Field>
        </div>
      </Sheet>

      <Sheet open={refOpen} onClose={() => setRefOpen(false)} title="Refund" footer={<Button className="w-full" loading={busy === "ref"} onClick={async () => { if (await run("ref", () => api(`/api/v1/admin/bookings/${props.id}/refunds`, { body: { amount: Number(ref.amount), method: ref.method, reason: ref.reason || undefined, complete: ref.complete } }), ref.complete ? "Refund recorded" : "Refund request created")) setRefOpen(false); }}>Save refund</Button>}>
        <div className="grid gap-3">
          <Field label={`Amount (refundable ${formatBDT(props.refundable)})`}><Input type="number" value={ref.amount} onChange={(e) => setRef({ ...ref, amount: e.target.value })} /></Field>
          <Field label="Method"><Select value={ref.method} onChange={(e) => setRef({ ...ref, method: e.target.value })}>{METHODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
          <Field label="Reason"><Input value={ref.reason} onChange={(e) => setRef({ ...ref, reason: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ref.complete} onChange={(e) => setRef({ ...ref, complete: e.target.checked })} className="h-4 w-4" /> Money already returned to the customer</label>
        </div>
      </Sheet>

      {resOpen && <AdminReschedule id={props.id} type={props.type} resourceId={props.resourceId} slotCount={props.slotCount} onClose={() => setResOpen(false)} onDone={() => { setResOpen(false); router.refresh(); }} />}
    </div>
  );
}

function AdminReschedule({ id, type, resourceId, slotCount, onClose, onDone }: { id: string; type: string; resourceId: string; slotCount: number; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const today = todayLocal();
  const [date, setDate] = useState(today);
  const [slots, setSlots] = useState<UISlot[] | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const load = async (d: string) => {
    setDate(d);
    setSel([]);
    setSlots(null);
    try {
      setSlots((await api<{ slots: UISlot[] }>(`/api/v1/availability?type=${type}&resourceId=${resourceId}&date=${d}`)).slots);
    } catch (e) {
      toast.error(errorMessage(e));
      setSlots([]);
    }
  };
  useEffect(() => {
    load(today);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Sheet open onClose={onClose} wide title="Reschedule booking" footer={<Button className="w-full" disabled={!sel.length} loading={busy} onClick={async () => { setBusy(true); try { await api(`/api/v1/bookings/${id}/reschedule`, { body: { date, slotStarts: sel } }); toast.success("Rescheduled"); onDone(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>Move to {sel.length} selected slot{sel.length === 1 ? "" : "s"}</Button>}>
      <div className="scroll-x mb-4">
        {Array.from({ length: 30 }, (_, i) => addDays(today, i)).map((d) => (
          <button key={d} onClick={() => load(d)} className={cn("focus-ring flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-xl border", d === date ? "border-neon bg-neon text-neon-ink" : "border-line")}>
            <span className="text-[10px]">{weekdayShort(d)}</span><span className="font-semibold">{dayNumber(d)}</span><span className="text-[10px]">{monthShort(d)}</span>
          </button>
        ))}
      </div>
      <p className="mb-3 text-xs text-muted">Originally {slotCount} slot{slotCount > 1 ? "s" : ""}. Price is recalculated for the new time; the original discount is kept.</p>
      {slots ? <SlotGrid slots={slots} selected={sel} onToggle={(s) => setSel((x) => toggleConsecutive(slots, x, s, 12))} /> : <p className="text-sm text-muted">Loading…</p>}
    </Sheet>
  );
}
