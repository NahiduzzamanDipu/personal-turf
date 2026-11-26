"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { Badge, Button, EmptyState, Field, Input, PageHeader, Select, Textarea, Toggle, cn } from "@/components/ui";
import { Confirm, Sheet, useToast } from "@/components/ui/client";
import { api, ApiClientError, errorMessage } from "@/lib/client";
import type { EntityDef, FieldDef } from "@/lib/entity-config";
import { formatBDT } from "@/lib/money";
import { formatDate, formatDateTime, formatMinute, toHHMM, parseHHMM, utcToLocal } from "@/lib/time";

type Row = Record<string, any> & { id: string };
type Options = Record<string, { value: string; label: string; group?: string }[]>;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Dhaka wall-clock <-> ISO for datetime-local inputs, independent of the browser's timezone. */
const isoToLocalInput = (iso: string | null | undefined) => {
  if (!iso) return "";
  const l = utcToLocal(new Date(iso));
  return `${l.date}T${toHHMM(l.minute)}`;
};
const localInputToIso = (v: string) => (v ? new Date(`${v}:00+06:00`).toISOString() : "");

export function EntityManager({ def, canEdit = true, description }: { def: EntityDef; canEdit?: boolean; description?: string }) {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState<Options>({});
  const pageSize = 25;

  const relations = useMemo(() => [...new Set(def.fields.filter((f) => f.relation).map((f) => f.relation!))], [def]);
  useEffect(() => {
    relations.forEach((r) => api<Options[string]>(`/api/v1/admin/options/${r}`).then((o) => setOptions((x) => ({ ...x, [r]: o }))).catch(() => {}));
  }, [relations]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize), ...(q ? { q } : {}) });
      for (const [k, v] of Object.entries(filters)) if (v) qs.set(`f.${k}`, v);
      const r = await api<{ rows: Row[]; total: number }>(`/api/v1/admin/entities/${def.key}?${qs}`);
      setRows(r.rows);
      setTotal(r.total);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [def.key, page, q, filters]);

  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const r = await api<{ deactivated?: boolean }>(`/api/v1/admin/entities/${def.key}/${deleting.id}`, { method: "DELETE" });
      toast.success(r.deactivated ? `${def.singular} has history, so it was deactivated instead` : `${def.singular} deleted`);
      setDeleting(null);
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const fieldByKey = Object.fromEntries(def.fields.map((f) => [f.key, f]));
  const render = (f: FieldDef | undefined, v: any) => display(f, v, options);
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div>
      <PageHeader title={def.label} subtitle={description ?? `${total} ${total === 1 ? def.singular.toLowerCase() : "items"}`} actions={canEdit && <Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add {def.singular.toLowerCase()}</Button>} />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input className="pl-9" placeholder={`Search ${def.label.toLowerCase()}…`} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search" />
        </div>
        {def.filters?.map((k) => {
          const f = fieldByKey[k];
          const opts = f?.options ?? (f?.relation ? options[f.relation] : []) ?? [];
          return (
            <Select key={k} className="sm:w-48" value={filters[k] ?? ""} onChange={(e) => { setFilters({ ...filters, [k]: e.target.value }); setPage(1); }} aria-label={f?.label ?? k}>
              <option value="">All {(f?.label ?? k).toLowerCase()}</option>
              {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          );
        })}
      </div>

      {error ? (
        <div className="rounded-2xl border border-bad/30 bg-bad/5 p-5 text-sm"><p className="text-bad">{error}</p><Button size="sm" variant="secondary" className="mt-3" onClick={load}>Retry</Button></div>
      ) : loading && !rows.length ? (
        <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-raised" />)}</div>
      ) : !rows.length ? (
        <EmptyState icon={<Plus className="h-5 w-5" />} title={q ? "No matches" : `No ${def.label.toLowerCase()} yet`} body={q ? "Try a different search." : undefined} action={canEdit && !q ? <Button onClick={() => setEditing("new")}>Add {def.singular.toLowerCase()}</Button> : undefined} />
      ) : (
        <>
          {/* Mobile: cards */}
          <ul className={cn("grid gap-2 md:hidden", loading && "opacity-60")}>
            {rows.map((r) => (
              <li key={r.id} className="card flex items-center gap-3 p-3.5">
                <button className="min-w-0 flex-1 text-left" onClick={() => canEdit && setEditing(r)}>
                  <p className="truncate font-medium">{String(r[def.titleField] ?? "—")}</p>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                    {def.columns.filter((c) => c !== def.titleField).slice(0, 3).map((c) => <span key={c}>{render(fieldByKey[c], r[c])}</span>)}
                  </div>
                </button>
                {canEdit && <button onClick={() => setDeleting(r)} className="focus-ring grid h-9 w-9 place-items-center rounded-lg text-muted hover:text-bad" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>}
              </li>
            ))}
          </ul>
          {/* Desktop: table */}
          <div className={cn("card hidden overflow-x-auto md:block", loading && "opacity-60")}>
            <table className="w-full text-sm">
              <thead className="border-b border-line/70 text-left text-xs text-muted">
                <tr>{def.columns.map((c) => <th key={c} className="px-4 py-3 font-medium">{fieldByKey[c]?.label ?? c}</th>)}<th className="w-24" /></tr>
              </thead>
              <tbody className="divide-y divide-line/50">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-white/[0.02]">
                    {def.columns.map((c, i) => <td key={c} className={cn("px-4 py-3", i === 0 && "font-medium")}>{render(fieldByKey[c], r[c])}</td>)}
                    <td className="px-2 py-2 text-right">
                      {canEdit && (
                        <div className="flex justify-end gap-1">
                          <button onClick={() => setEditing(r)} className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-ink" aria-label={`Edit ${r[def.titleField]}`}><Pencil className="h-4 w-4" /></button>
                          <button onClick={() => setDeleting(r)} className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-bad/10 hover:text-bad" aria-label={`Delete ${r[def.titleField]}`}><Trash2 className="h-4 w-4" /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="mt-4 flex items-center justify-between text-sm text-muted">
              <span>Page {page} of {pages}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
                <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
              </div>
            </div>
          )}
        </>
      )}

      {editing && <EntityForm def={def} row={editing === "new" ? null : editing} options={options} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      <Confirm open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} loading={busy} danger confirmLabel="Delete" title={`Delete ${deleting?.[def.titleField] ?? def.singular.toLowerCase()}?`} body="Items with booking history are deactivated instead of deleted, so records stay intact." />
    </div>
  );
}

function display(f: FieldDef | undefined, v: any, options: Options): React.ReactNode {
  if (v === null || v === undefined || v === "") return <span className="text-muted">—</span>;
  switch (f?.type) {
    case "boolean":
      return v ? <Badge tone="green">Yes</Badge> : <Badge>No</Badge>;
    case "money":
      return formatBDT(v);
    case "minutes":
      return formatMinute(v);
    case "datetime":
      return formatDateTime(new Date(v));
    case "date":
      return formatDate(v);
    case "relation":
      return options[f.relation!]?.find((o) => o.value === v)?.label ?? "…";
    case "select":
      return <Badge tone={/ACTIVE|OPEN|GOOD|CONFIRMED/.test(v) ? "green" : /MAINT|WORN|PENDING|DRAFT/.test(v) ? "orange" : /INACTIVE|BROKEN|CANCEL/.test(v) ? "red" : "gray"}>{f.options?.find((o) => o.value === v)?.label ?? v}</Badge>;
    default:
      return <span className="line-clamp-1 max-w-[280px]">{String(v)}</span>;
  }
}

function initialValue(f: FieldDef, row: Row | null) {
  const v = row ? row[f.key] : f.default;
  switch (f.type) {
    case "boolean":
      return v ?? false;
    case "images":
    case "relationMulti":
      return Array.isArray(v) ? v : [];
    case "datetime":
      return row ? isoToLocalInput(v) : "";
    case "days":
      return v ?? "0,1,2,3,4,5,6";
    default:
      return v ?? "";
  }
}

function EntityForm({ def, row, options, onClose, onSaved }: { def: EntityDef; row: Row | null; options: Options; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [values, setValues] = useState<Record<string, any>>(() => Object.fromEntries(def.fields.map((f) => [f.key, initialValue(f, row)])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setValues((x) => ({ ...x, [k]: v }));

  const save = async () => {
    const errs: Record<string, string> = {};
    for (const f of def.fields) if (f.required && (values[f.key] === "" || values[f.key] == null)) errs[f.key] = `${f.label} is required`;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const payload: Record<string, any> = {};
    for (const f of def.fields) {
      let v = values[f.key];
      if (f.type === "datetime") v = localInputToIso(v);
      if (f.type === "select" && typeof f.options?.[0]?.value === "string" && /^\d+$/.test(f.options[0].value) && v !== "") v = Number(v);
      payload[f.key] = v;
    }
    setBusy(true);
    try {
      await api(`/api/v1/admin/entities/${def.key}${row ? `/${row.id}` : ""}`, { method: row ? "PATCH" : "POST", body: payload });
      toast.success(`${def.singular} ${row ? "updated" : "created"}`);
      onSaved();
    } catch (e) {
      if (e instanceof ApiClientError && e.details && typeof e.details === "object") setErrors(Object.fromEntries(Object.entries(e.details as Record<string, string[]>).map(([k, v]) => [k, v?.[0] ?? "Invalid"])));
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // Auto-slug from name/title on create.
  const onTitleChange = (k: string, v: string) => {
    set(k, v);
    if (!row && def.fields.some((f) => f.key === "slug") && (k === "name" || k === "title")) set("slug", v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
  };

  return (
    <Sheet open onClose={onClose} wide title={`${row ? "Edit" : "New"} ${def.singular.toLowerCase()}`} footer={<div className="flex gap-2"><Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button><Button className="flex-1" loading={busy} onClick={save}>{row ? "Save changes" : `Create ${def.singular.toLowerCase()}`}</Button></div>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {def.fields.filter((f) => !f.hideInForm).map((f) => (
          <Field key={f.key} label={f.label + (f.required ? " *" : "")} hint={f.hint} error={errors[f.key]} className={f.col === 2 || ["textarea", "images", "relationMulti"].includes(f.type) ? "sm:col-span-2" : ""} htmlFor={`f-${f.key}`}>
            <FieldInput f={f} value={values[f.key]} onChange={(v) => (f.key === "name" || f.key === "title" ? onTitleChange(f.key, v) : set(f.key, v))} options={f.relation ? options[f.relation] ?? [] : f.options ?? []} resourceType={values.resourceType} />
          </Field>
        ))}
      </div>
    </Sheet>
  );
}

function FieldInput({ f, value, onChange, options, resourceType }: { f: FieldDef; value: any; onChange: (v: any) => void; options: { value: string; label: string; group?: string }[]; resourceType?: string }) {
  const id = `f-${f.key}`;
  switch (f.type) {
    case "textarea":
      return <Textarea id={id} rows={4} value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} />;
    case "number":
    case "money":
      return <Input id={id} type="number" inputMode="numeric" min={f.min} max={f.max} value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} />;
    case "boolean":
      return <div className="flex h-11 items-center"><Toggle checked={!!value} onChange={onChange} label={f.label} /></div>;
    case "minutes":
      return <Input id={id} type="time" step={900} value={value === "" || value == null ? "" : toHHMM(Number(value))} onChange={(e) => onChange(e.target.value ? (e.target.value === "00:00" && f.key.startsWith("close") ? 1440 : parseHHMM(e.target.value)) : "")} />;
    case "datetime":
      return <Input id={id} type="datetime-local" value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
    case "date":
      return <Input id={id} type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
    case "select":
      return (
        <Select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
          {!f.required && <option value="">—</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      );
    case "relation": {
      const opts = f.relation === "resources" && resourceType ? options.filter((o) => o.group === resourceType) : options;
      return (
        <Select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
          <option value="">{f.required ? "Select…" : "— None —"}</option>
          {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      );
    }
    case "relationMulti":
      return (
        <div className="flex flex-wrap gap-2">
          {options.map((o) => {
            const on = (value as string[]).includes(o.value);
            return <button type="button" key={o.value} onClick={() => onChange(on ? value.filter((x: string) => x !== o.value) : [...value, o.value])} className={cn("focus-ring h-9 rounded-full border px-3 text-sm", on ? "border-neon bg-neon/10 text-neon" : "border-line text-muted")} aria-pressed={on}>{o.label}</button>;
          })}
          {!options.length && <p className="text-sm text-muted">Nothing to choose yet.</p>}
        </div>
      );
    case "days": {
      const set = new Set(String(value).split(",").filter(Boolean));
      return (
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map((d, i) => {
            const on = set.has(String(i));
            return <button type="button" key={d} aria-pressed={on} onClick={() => { on ? set.delete(String(i)) : set.add(String(i)); onChange([...set].sort().join(",")); }} className={cn("focus-ring h-9 w-11 rounded-lg border text-xs font-medium", on ? "border-neon bg-neon/10 text-neon" : "border-line text-muted")}>{d}</button>;
          })}
        </div>
      );
    }
    case "images":
      return <ImagesInput value={value} onChange={onChange} />;
    case "image":
      return <ImagesInput value={value ? [value] : []} onChange={(a) => onChange(a[a.length - 1] ?? "")} single />;
    default:
      return <Input id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} />;
  }
}

function ImagesInput({ value, onChange, single }: { value: string[]; onChange: (v: string[]) => void; single?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const urls: string[] = [];
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        urls.push((await api<{ url: string }>("/api/v1/admin/uploads", { body: fd })).url);
      }
      onChange(single ? urls.slice(-1) : [...value, ...urls]);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map((u) => (
            <div key={u} className="relative h-20 w-28 overflow-hidden rounded-xl border border-line bg-raised bg-cover bg-center" style={{ backgroundImage: /\.(mp4|webm)$/i.test(u) ? undefined : `url(${u})` }}>
              {/\.(mp4|webm)$/i.test(u) && <span className="absolute inset-0 grid place-items-center text-xs text-muted">Video</span>}
              <button type="button" onClick={() => onChange(value.filter((x) => x !== u))} className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/70" aria-label="Remove"><X className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className={cn("focus-within:ring-2 focus-within:ring-neon/60 flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line px-4 text-sm text-muted hover:border-neon/60 hover:text-ink", busy && "opacity-60")}>
          <Upload className="h-4 w-4" /> {busy ? "Uploading…" : "Upload"}
          <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm" multiple={!single} disabled={busy} onChange={(e) => upload(e.target.files)} />
        </label>
        <div className="flex flex-1 gap-2">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="…or paste an image URL" aria-label="Image URL" />
          <Button type="button" variant="secondary" disabled={!/^(https:\/\/|\/)/.test(url)} onClick={() => { onChange(single ? [url] : [...value, url]); setUrl(""); }}>Add</Button>
        </div>
      </div>
    </div>
  );
}
