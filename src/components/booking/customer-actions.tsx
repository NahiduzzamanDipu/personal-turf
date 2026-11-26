"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Download, Video, XCircle } from "lucide-react";
import { Badge, Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { Confirm, Sheet, useToast } from "@/components/ui/client";
import { api, errorMessage } from "@/lib/client";
import { addDays, dayNumber, formatDateTime, monthShort, todayLocal, weekdayShort } from "@/lib/time";
import { SlotGrid, toggleConsecutive, type UISlot } from "./slot-picker";
import { cn } from "@/components/ui";

type Footage = { id: string; status: string; segment: string; createdAt: string; rejectReason: string | null; files: { id: string; expiresAt: string; sizeBytes: number | null }[] };

const FOOTAGE_TONE: Record<string, "green" | "orange" | "red" | "gray" | "blue"> = { READY: "green", REJECTED: "red", FAILED: "orange", EXPIRED: "gray", PENDING_REVIEW: "orange", REQUESTED: "orange", APPROVED: "blue", SEARCHING: "blue", PROCESSING: "blue" };
const FOOTAGE_TEXT: Record<string, string> = { FAILED: "Being prepared by staff", PENDING_REVIEW: "Pending review" };

export function CustomerActions(props: {
  bookingId: string;
  access?: string | null;
  type: string;
  status: string;
  canCancel: boolean;
  cancelDeadline: string | null;
  canReschedule: boolean;
  slotCount: number;
  resourceId: string;
  canRequestFootage: boolean;
  footage: Footage[];
  cameras: { id: string; name: string }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [footageOpen, setFootageOpen] = useState(false);
  const [resOpen, setResOpen] = useState(false);
  const [fr, setFr] = useState({ segment: "FULL", customStart: "", customEnd: "", channelIds: [] as string[], note: "" });
  const q = props.access ? `?access=${encodeURIComponent(props.access)}` : "";
  const body = (extra: object) => ({ ...extra, access: props.access ?? undefined });

  const cancel = async () => {
    setBusy(true);
    try {
      await api(`/api/v1/bookings/${props.bookingId}/cancel`, { body: body({}) });
      toast.success("Booking cancelled");
      setConfirmCancel(false);
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const requestFootage = async () => {
    setBusy(true);
    try {
      await api(`/api/v1/bookings/${props.bookingId}/footage`, { body: body({ segment: fr.segment, customStart: fr.customStart ? new Date(fr.customStart).toISOString() : undefined, customEnd: fr.customEnd ? new Date(fr.customEnd).toISOString() : undefined, channelIds: fr.channelIds, note: fr.note }) });
      toast.success("Footage requested. We'll SMS you when it's ready.");
      setFootageOpen(false);
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const download = async (requestId: string) => {
    try {
      const r = await api<{ url: string }>(`/api/v1/footage/${requestId}/link`, { body: body({}) });
      window.location.href = r.url;
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="grid gap-4">
      <div className="grid gap-2 sm:grid-cols-2">
        {props.canReschedule && <Button variant="secondary" onClick={() => setResOpen(true)}><CalendarClock className="h-4 w-4" /> Reschedule</Button>}
        {props.canCancel && <Button variant="danger" onClick={() => setConfirmCancel(true)}><XCircle className="h-4 w-4" /> Cancel booking</Button>}
        {props.canRequestFootage && <Button onClick={() => setFootageOpen(true)} className="sm:col-span-2"><Video className="h-4 w-4" /> Request match footage</Button>}
      </div>
      {props.cancelDeadline && (props.canCancel || props.canReschedule) && <p className="text-xs text-muted">Free changes until {formatDateTime(new Date(props.cancelDeadline))}.</p>}

      {props.footage.length > 0 && (
        <Card className="divide-y divide-line/60">
          <p className="p-4 font-semibold">Match footage</p>
          {props.footage.map((f) => (
            <div key={f.id} className="flex items-center justify-between gap-3 p-4 text-sm">
              <div>
                <p className="font-medium">{f.segment.replace("_", " ").toLowerCase()} match</p>
                <p className="text-xs text-muted">Requested {formatDateTime(new Date(f.createdAt))}{f.rejectReason ? ` · ${f.rejectReason}` : ""}</p>
              </div>
              {f.status === "READY" && f.files.length ? (
                <Button size="sm" onClick={() => download(f.id)}><Download className="h-4 w-4" /> Download</Button>
              ) : (
                <Badge tone={FOOTAGE_TONE[f.status] ?? "gray"}>{FOOTAGE_TEXT[f.status] ?? f.status.replace("_", " ").toLowerCase()}</Badge>
              )}
            </div>
          ))}
        </Card>
      )}

      <Confirm open={confirmCancel} onClose={() => setConfirmCancel(false)} onConfirm={cancel} loading={busy} danger title="Cancel this booking?" confirmLabel="Yes, cancel" body="Your slot will be released immediately. If you paid an advance, a refund request is created according to our refund policy." />

      <Sheet open={footageOpen} onClose={() => setFootageOpen(false)} title="Request match footage" footer={<Button className="w-full" size="lg" loading={busy} onClick={requestFootage}>Submit request</Button>}>
        <div className="grid gap-4">
          <p className="text-sm text-muted">We'll pull the CCTV recording for your booked time. Links expire after a few days, so download it once it's ready.</p>
          <Field label="Which part?">
            <Select value={fr.segment} onChange={(e) => setFr({ ...fr, segment: e.target.value })}>
              <option value="FULL">Full match</option>
              <option value="FIRST_HALF">First half</option>
              <option value="SECOND_HALF">Second half</option>
              <option value="CUSTOM">Custom time range</option>
            </Select>
          </Field>
          {fr.segment === "CUSTOM" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="From"><Input type="datetime-local" value={fr.customStart} onChange={(e) => setFr({ ...fr, customStart: e.target.value })} /></Field>
              <Field label="To"><Input type="datetime-local" value={fr.customEnd} onChange={(e) => setFr({ ...fr, customEnd: e.target.value })} /></Field>
            </div>
          )}
          {props.cameras.length > 1 && (
            <fieldset>
              <legend className="label mb-2">Cameras (optional)</legend>
              <div className="grid gap-2">
                {props.cameras.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--neon))]" checked={fr.channelIds.includes(c.id)} onChange={(e) => setFr({ ...fr, channelIds: e.target.checked ? [...fr.channelIds, c.id] : fr.channelIds.filter((x) => x !== c.id) })} />
                    {c.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <Field label="Note (optional)"><Textarea rows={2} value={fr.note} onChange={(e) => setFr({ ...fr, note: e.target.value })} placeholder="e.g. the goal around 9:40 PM" /></Field>
        </div>
      </Sheet>

      {resOpen && <RescheduleSheet bookingId={props.bookingId} access={props.access} type={props.type} resourceId={props.resourceId} slotCount={props.slotCount} onClose={() => setResOpen(false)} onDone={() => { setResOpen(false); router.refresh(); }} query={q} />}
    </div>
  );
}

function RescheduleSheet({ bookingId, access, type, resourceId, slotCount, onClose, onDone }: { bookingId: string; access?: string | null; type: string; resourceId: string; slotCount: number; onClose: () => void; onDone: () => void; query: string }) {
  const toast = useToast();
  const today = todayLocal();
  const [date, setDate] = useState(today);
  const [slots, setSlots] = useState<UISlot[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setLoading(true);
    setSel([]);
    api<{ slots: UISlot[] }>(`/api/v1/availability?type=${type}&resourceId=${resourceId}&date=${date}`)
      .then((a) => setSlots(a.slots))
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, type, resourceId]);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/v1/bookings/${bookingId}/reschedule`, { body: { date, slotStarts: sel, access: access ?? undefined } });
      toast.success("Booking moved");
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open onClose={onClose} title="Reschedule" wide footer={<Button className="w-full" size="lg" disabled={sel.length !== slotCount} loading={busy} onClick={save}>{sel.length === slotCount ? "Move booking here" : `Select ${slotCount} consecutive slot${slotCount > 1 ? "s" : ""}`}</Button>}>
      <div className="scroll-x mb-4">
        {Array.from({ length: 14 }, (_, i) => addDays(today, i)).map((d) => (
          <button key={d} onClick={() => setDate(d)} className={cn("focus-ring flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-xl border", d === date ? "border-neon bg-neon text-neon-ink" : "border-line")}>
            <span className="text-[10px]">{weekdayShort(d)}</span><span className="font-semibold">{dayNumber(d)}</span><span className="text-[10px]">{monthShort(d)}</span>
          </button>
        ))}
      </div>
      {loading ? <p className="text-sm text-muted">Loading slots…</p> : <SlotGrid slots={slots} selected={sel} onToggle={(s) => setSel((x) => toggleConsecutive(slots, x, s, slotCount))} />}
    </Sheet>
  );
}
