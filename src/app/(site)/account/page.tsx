import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarPlus, ChevronRight, Gamepad2, MapPin } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { formatBDT } from "@/lib/money";
import { formatDate, formatRange } from "@/lib/time";
import { Badge, EmptyState, LinkButton } from "@/components/ui";
import { STATUS_LABEL, statusTone, type BookingStatus } from "@/server/bookings/status";
import { LogoutButton } from "@/components/site/logout";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My bookings", robots: { index: false } };

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account");
  if (user.isStaff) redirect("/admin");
  const bookings = user.customerId ? await db.booking.findMany({ where: { customerId: user.customerId }, orderBy: { startsAt: "desc" }, take: 100 }) : [];
  const now = new Date();
  const upcoming = bookings.filter((b) => b.endsAt >= now && !["CANCELLED", "REJECTED"].includes(b.status)).reverse();
  const past = bookings.filter((b) => !upcoming.includes(b));
  return (
    <div className="container-x max-w-3xl py-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <h1 className="h-display text-2xl">Hi, {user.name.split(" ")[0]}</h1>
          <p className="text-sm text-muted">{user.phone}</p>
        </div>
        <LogoutButton />
      </div>
      <h2 className="mb-3 font-semibold">Upcoming</h2>
      {upcoming.length ? <List items={upcoming} /> : <EmptyState icon={<CalendarPlus className="h-5 w-5" />} title="No upcoming bookings" action={<LinkButton href="/book">Book a turf</LinkButton>} />}
      {past.length > 0 && (<><h2 className="mb-3 mt-8 font-semibold">History</h2><List items={past} /></>)}
    </div>
  );
}

function List({ items }: { items: { id: string; code: string; type: string; resourceName: string; gameName: string | null; startsAt: Date; endsAt: Date; status: string; total: number }[] }) {
  return (
    <ul className="card divide-y divide-line/60">
      {items.map((b) => (
        <li key={b.id}>
          <Link href={`/account/bookings/${b.id}`} className="flex items-center gap-3 p-4 hover:bg-white/[0.02]">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-raised text-neon">{b.type === "TURF" ? <MapPin className="h-5 w-5" /> : <Gamepad2 className="h-5 w-5" />}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{b.resourceName}{b.gameName ? ` · ${b.gameName}` : ""}</p>
              <p className="text-xs text-muted">{formatDate(b.startsAt)} · {formatRange(b.startsAt, b.endsAt)} · {formatBDT(b.total)}</p>
            </div>
            <Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status as BookingStatus]}</Badge>
            <ChevronRight className="h-4 w-4 text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
