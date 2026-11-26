"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { api, ApiClientError, errorMessage } from "@/lib/client";

function useFieldErrors() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const fromError = (e: unknown) => {
    if (e instanceof ApiClientError && e.details && typeof e.details === "object") {
      setErrors(Object.fromEntries(Object.entries(e.details as Record<string, string[]>).map(([k, v]) => [k, v?.[0] ?? "Invalid"])));
    }
  };
  return { errors, setErrors, fromError };
}

export function ContactForm() {
  const toast = useToast();
  const [f, setF] = useState({ name: "", phone: "", email: "", message: "" });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const { errors, setErrors, fromError } = useFieldErrors();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api("/api/v1/contact", { body: f });
      setSent(true);
      toast.success("Message sent — we'll get back to you soon.");
    } catch (err) {
      fromError(err);
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  if (sent) return <div className="card p-6 text-center"><p className="font-semibold">Thanks, {f.name.split(" ")[0]}!</p><p className="mt-1 text-sm text-muted">We usually reply within a few hours.</p></div>;
  return (
    <form onSubmit={submit} className="card grid gap-3 p-5" noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" htmlFor="c-name" error={errors.name}><Input id="c-name" required autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Mobile" htmlFor="c-phone" error={errors.phone}><Input id="c-phone" type="tel" required autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01XXXXXXXXX" /></Field>
      </div>
      <Field label="Email (optional)" htmlFor="c-email" error={errors.email}><Input id="c-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Message" htmlFor="c-msg" error={errors.message}><Textarea id="c-msg" required rows={4} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
      <Button type="submit" loading={busy}>Send message</Button>
    </form>
  );
}

export function AuthForm({ mode, next }: { mode: "login" | "register"; next?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState({ identifier: "", password: "", name: "", phone: "", email: "" });
  const [busy, setBusy] = useState(false);
  const { errors, setErrors, fromError } = useFieldErrors();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await api<{ redirect: string }>(`/api/v1/auth/${mode}`, { body: mode === "login" ? { identifier: f.identifier, password: f.password } : { name: f.name, phone: f.phone, email: f.email, password: f.password } });
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : r.redirect);
      router.refresh();
    } catch (err) {
      fromError(err);
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="grid gap-3" noValidate>
      {mode === "register" && (
        <>
          <Field label="Full name" htmlFor="a-name" error={errors.name}><Input id="a-name" autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Mobile number" htmlFor="a-phone" error={errors.phone} hint="Used for booking SMS and sign-in"><Input id="a-phone" type="tel" autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01XXXXXXXXX" /></Field>
          <Field label="Email (optional)" htmlFor="a-email" error={errors.email}><Input id="a-email" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        </>
      )}
      {mode === "login" && (
        <Field label="Email or mobile" htmlFor="a-id" error={errors.identifier}><Input id="a-id" autoComplete="username" value={f.identifier} onChange={(e) => setF({ ...f, identifier: e.target.value })} /></Field>
      )}
      <Field label="Password" htmlFor="a-pw" error={errors.password} hint={mode === "register" ? "At least 8 characters with letters and numbers" : undefined}>
        <Input id="a-pw" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      </Field>
      <Button type="submit" size="lg" loading={busy} className="mt-1">{mode === "login" ? "Sign in" : "Create account"}</Button>
    </form>
  );
}

export function LookupForm({ initialCode }: { initialCode?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [code, setCode] = useState(initialCode ?? "");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ id: string; access: string }>("/api/v1/bookings/lookup", { body: { code, phone } });
      router.push(`/booking/${r.id}?access=${encodeURIComponent(r.access)}`);
    } catch (err) {
      toast.error(err instanceof ApiClientError && err.status === 404 ? "No booking matches that ID and phone number." : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="card grid gap-3 p-5">
      <Field label="Booking ID" htmlFor="l-code"><Input id="l-code" className="font-mono uppercase" value={code} onChange={(e) => setCode(e.target.value)} placeholder="TF-XXXXXX" required /></Field>
      <Field label="Mobile used for booking" htmlFor="l-phone"><Input id="l-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" required /></Field>
      <Button type="submit" loading={busy}>Find booking</Button>
    </form>
  );
}

export function EventRegisterForm({ eventId, teamBased, me }: { eventId: string; teamBased: boolean; me: { name: string; phone: string | null } | null }) {
  const toast = useToast();
  const [f, setF] = useState({ name: me?.name ?? "", phone: me?.phone ?? "", teamName: "", members: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const { errors, setErrors, fromError } = useFieldErrors();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api(`/api/v1/events/${eventId}/register`, { body: f });
      setDone(true);
      toast.success("You're registered! Check your SMS for details.");
    } catch (err) {
      fromError(err);
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  if (done) return <div className="card p-5 text-center"><p className="font-semibold">Registration received</p><p className="mt-1 text-sm text-muted">Our team will confirm your spot and payment by SMS.</p></div>;
  return (
    <form onSubmit={submit} className="card grid gap-3 p-5" noValidate>
      <p className="font-semibold">Register</p>
      <Field label="Your name" htmlFor="e-name" error={errors.name}><Input id="e-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Mobile" htmlFor="e-phone" error={errors.phone}><Input id="e-phone" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01XXXXXXXXX" /></Field>
      {teamBased && (
        <>
          <Field label="Team name" htmlFor="e-team" error={errors.teamName}><Input id="e-team" value={f.teamName} onChange={(e) => setF({ ...f, teamName: e.target.value })} /></Field>
          <Field label="Players (one per line)" htmlFor="e-mem"><Textarea id="e-mem" rows={4} value={f.members} onChange={(e) => setF({ ...f, members: e.target.value })} /></Field>
        </>
      )}
      <Button type="submit" loading={busy}>Register</Button>
    </form>
  );
}
