import Link from "next/link";
import { pageGuard } from "@/server/admin/guard";
import { db } from "@/lib/db";
import { getSmsProvider } from "@/integrations/sms";
import { Badge, Card, PageHeader, Stat, buttonClass } from "@/components/ui";
import { Tabs } from "@/components/admin/tabs";
import { EntityPage } from "@/components/admin/entity-page";
import { RetryButton, SmsTester } from "@/components/admin/integrations";
import { formatDateTime } from "@/lib/time";
import { maskPhone } from "@/lib/phone";

export const metadata = { title: "SMS Management" };

export default async function SmsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await pageGuard("sms.manage");
  const sp = await searchParams;
  const since = new Date(Date.now() - 30 * 86400_000);
  const [provider, logs, counts] = await Promise.all([
    getSmsProvider(),
    db.notificationLog.findMany({ where: { channel: "SMS", ...(sp.status ? { status: sp.status } : {}) }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.notificationLog.groupBy({ by: ["status"], where: { channel: "SMS", createdAt: { gte: since } }, _count: { _all: true } }),
  ]);
  const balance = provider ? await provider.balance().catch(() => null) : null;
  const c = (s: string) => counts.find((x) => x.status === s)?._count._all ?? 0;
  return (
    <div className="space-y-5">
      <PageHeader title="SMS Management" subtitle="Queue-based delivery with retries and duplicate protection" actions={<Link href="/admin/integrations" className={buttonClass("secondary", "md")}>Provider settings</Link>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Provider" value={<span className="text-lg">{provider ? "BulkSMSBD" : "Not configured"}</span>} sub={balance ? (balance.ok ? `Balance: ${balance.balance}` : balance.error) : "Balance API not configured"} />
        <Stat label="Sent (30 days)" value={c("SENT")} />
        <Stat label="Failed (30 days)" value={c("FAILED")} tone="bad" />
        <Stat label="Queued / skipped" value={`${c("QUEUED")} / ${c("SKIPPED")}`} tone="warn" />
      </div>
      <Tabs
        tabs={[
          {
            key: "l",
            label: "Message log",
            content: (
              <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
                <div>
                  <div className="mb-3 flex flex-wrap gap-2">{["", "SENT", "FAILED", "QUEUED", "SKIPPED"].map((s) => <Link key={s} href={s ? `?status=${s}` : "?"} className={buttonClass((sp.status ?? "") === s ? "primary" : "secondary", "sm")}>{s ? s.toLowerCase() : "all"}</Link>)}</div>
                  <Card className="divide-y divide-line/60">
                    {logs.map((l) => (
                      <div key={l.id} className="p-3.5 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-medium">{l.event} <span className="text-muted">→ {maskPhone(l.recipient)}</span></p>
                          <div className="flex items-center gap-1">{["FAILED", "SKIPPED"].includes(l.status) && <RetryButton id={l.id} />}<Badge tone={l.status === "SENT" ? "green" : l.status === "FAILED" ? "red" : l.status === "SKIPPED" ? "gray" : "orange"}>{l.status.toLowerCase()}</Badge></div>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-muted">{l.body}</p>
                        <p className="mt-1 text-[11px] text-muted">{formatDateTime(l.createdAt)} · attempts {l.attempts}{l.providerRef ? ` · ref ${l.providerRef}` : ""}{l.error ? ` · ${l.error}` : ""}</p>
                      </div>
                    ))}
                    {!logs.length && <p className="p-6 text-center text-sm text-muted">No messages yet.</p>}
                  </Card>
                </div>
                <SmsTester configured={!!provider} />
              </div>
            ),
          },
          { key: "t", label: "Templates", content: <EntityPage entity="templates" description="One template per event and channel. Disable a template to stop that notification. Promotional SMS only go to customers who consented." /> },
        ]}
      />
    </div>
  );
}
