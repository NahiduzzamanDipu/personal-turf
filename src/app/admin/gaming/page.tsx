import Link from "next/link";
import { Gamepad2, Plus, Wrench } from "lucide-react";
import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, formatRange, localToUtc, todayLocal } from "@/lib/time";
import { formatBDT } from "@/lib/money";
import { STATUS_LABEL, statusTone, type BookingStatus } from "@/server/bookings/status";
import { Badge, Card, LinkButton, PageHeader, Stat, cn } from "@/components/ui";

export const metadata = { title: "Gaming Zone" };

export default async function GamingAdminPage() {
  const user = await pageGuard("gaming.view");
  const today = todayLocal();
  const now = new Date();
  const [setups, bookings, games, monthRevenue] = await Promise.all([
    db.gamingSetup.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { sortOrder: "asc" }, include: { games: { include: { game: true } }, equipment: true } }),
    db.booking.findMany({ where: { type: "GAMING", startsAt: { gte: localToUtc(today, 0), lt: localToUtc(addDays(today, 1), 360) }, status: { notIn: ["CANCELLED", "REJECTED"] } }, orderBy: { startsAt: "asc" }, include: { customer: { select: { name: true, phone: true } } } }),
    db.booking.groupBy({ by: ["gameName"], where: { type: "GAMING", gameName: { not: null }, startsAt: { gte: localToUtc(addDays(today, -30), 0) }, status: { notIn: ["CANCELLED", "REJECTED"] } }, _count: { _all: true }, orderBy: { _count: { gameName: "desc" } }, take: 5 }),
    db.payment.aggregate({ where: { status: "COMPLETED", booking: { type: "GAMING" }, createdAt: { gte: localToUtc(`${today.slice(0, 8)}01`, 0) } }, _sum: { amount: true } }),
  ]);
  const inUse = (id: string) => bookings.find((b) => b.resourceId === id && b.startsAt <= now && b.endsAt > now);
  return (
    <div className="space-y-6">
      <PageHeader title="Gaming Zone" subtitle="Live station board and today's sessions" actions={can(user, "gaming.manage_bookings") && <LinkButton href="/admin/bookings/new"><Plus className="h-4 w-4" /> New session</LinkButton>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sessions today" value={bookings.length} />
        <Stat label="Stations in use" value={`${setups.filter((s) => inUse(s.id)).length} / ${setups.length}`} />
        <Stat label="Under maintenance" value={setups.filter((s) => s.status === "MAINTENANCE").length} tone="warn" />
        {can(user, "payments.view") && <Stat label="Revenue this month" value={formatBDT(monthRevenue._sum.amount ?? 0)} />}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {setups.map((s) => {
          const cur = inUse(s.id);
          const next = bookings.find((b) => b.resourceId === s.id && b.startsAt > now);
          return (
            <Card key={s.id} className={cn("p-4", cur && "border-bad/40", s.status === "MAINTENANCE" && "border-warn/40")}>
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 font-semibold"><Gamepad2 className="h-4 w-4 text-neon" />{s.name}</p>
                {s.status === "MAINTENANCE" ? <Badge tone="orange"><Wrench className="h-3 w-3" />Maintenance</Badge> : cur ? <Badge tone="red">In use</Badge> : <Badge tone="green">Free</Badge>}
              </div>
              <p className="mt-1 text-xs text-muted">{s.display} · {formatBDT(s.hourlyPrice)}/hr · {s.equipment.length} items</p>
              {cur && <Link href={`/admin/bookings/${cur.id}`} className="mt-3 block rounded-xl bg-bad/10 p-2.5 text-sm"><span className="font-medium">{cur.customer.name}</span> · {cur.gameName} · until {formatRange(cur.startsAt, cur.endsAt).split("–")[1]}</Link>}
              {next && <Link href={`/admin/bookings/${next.id}`} className="mt-2 block text-xs text-muted hover:text-ink">Next: {formatRange(next.startsAt, next.endsAt)} · {next.customer.name}</Link>}
              <div className="mt-3 flex flex-wrap gap-1">{s.games.slice(0, 4).map((g) => <Badge key={g.gameId}>{g.game.name}</Badge>)}</div>
            </Card>
          );
        })}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between"><p className="font-semibold">Today's sessions</p><Link href={`/admin/bookings?type=GAMING&from=${today}&to=${today}`} className="text-sm text-muted hover:text-ink">All</Link></div>
          {bookings.length ? (
            <ul className="divide-y divide-line/60 text-sm">
              {bookings.map((b) => (
                <li key={b.id}><Link href={`/admin/bookings/${b.id}`} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><p className="truncate font-medium">{b.customer.name} · {b.resourceName}</p><p className="text-xs text-muted">{formatRange(b.startsAt, b.endsAt)} · {b.gameName}</p></div><Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status as BookingStatus]}</Badge></Link></li>
              ))}
            </ul>
          ) : <p className="py-6 text-center text-sm text-muted">No gaming sessions today.</p>}
        </Card>
        <Card className="p-5">
          <p className="mb-3 font-semibold">Top games (30 days)</p>
          {games.length ? <ul className="space-y-2 text-sm">{games.map((g) => <li key={g.gameName} className="flex justify-between"><span>{g.gameName}</span><span className="text-muted">{g._count._all}</span></li>)}</ul> : <p className="text-sm text-muted">No data yet.</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            {can(user, "gaming.manage_catalog") && <><LinkButton href="/admin/games" size="sm" variant="secondary">Manage games</LinkButton><LinkButton href="/admin/setups" size="sm" variant="secondary">Setups & equipment</LinkButton></>}
          </div>
        </Card>
      </div>
    </div>
  );
}
