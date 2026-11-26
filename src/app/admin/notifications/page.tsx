import Link from "next/link";
import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { Badge, Card, PageHeader, buttonClass } from "@/components/ui";
import { Tabs } from "@/components/admin/tabs";
import { BroadcastForm, MarkAllRead } from "@/components/admin/notify";
import { RetryButton } from "@/components/admin/integrations";
import { formatDateTime } from "@/lib/time";
import { maskPhone } from "@/lib/phone";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await pageGuard("notifications.send", "sms.manage");
  const [inbox, logs, consented] = await Promise.all([
    db.inAppNotification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.notificationLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    db.customer.count({ where: { smsConsent: true, status: { not: "BLOCKED" } } }),
  ]);
  return (
    <div>
      <PageHeader title="Notifications" subtitle="Your inbox, every outgoing message, and consent-based promotions" actions={can(user, "sms.manage") && <Link href="/admin/sms" className={buttonClass("secondary", "md")}>Templates</Link>} />
      <Tabs
        tabs={[
          {
            key: "i",
            label: `Inbox (${inbox.filter((n) => !n.readAt).length})`,
            content: (
              <div className="space-y-3">
                <div className="flex justify-end"><MarkAllRead /></div>
                <Card className="divide-y divide-line/60">
                  {inbox.map((n) => (
                    <div key={n.id} className="flex items-start justify-between gap-3 p-4 text-sm">
                      <div><p className={n.readAt ? "" : "font-semibold"}>{n.title}</p><p className="text-muted">{n.body}</p><p className="mt-1 text-xs text-muted">{formatDateTime(n.createdAt)}</p></div>
                      {!n.readAt && <span className="mt-1.5 h-2 w-2 rounded-full bg-neon" />}
                    </div>
                  ))}
                  {!inbox.length && <p className="p-6 text-center text-sm text-muted">No notifications.</p>}
                </Card>
              </div>
            ),
          },
          {
            key: "l",
            label: "All channels log",
            content: (
              <Card className="divide-y divide-line/60">
                {logs.map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                    <div className="min-w-0"><p className="truncate"><Badge>{l.channel}</Badge> <span className="font-medium">{l.event}</span> → {l.channel === "SMS" ? maskPhone(l.recipient) : l.recipient}</p><p className="truncate text-xs text-muted">{formatDateTime(l.createdAt)} · {l.error ?? l.body.slice(0, 80)}</p></div>
                    <div className="flex items-center gap-1">{["FAILED", "SKIPPED"].includes(l.status) && <RetryButton id={l.id} />}<Badge tone={l.status === "SENT" ? "green" : l.status === "FAILED" ? "red" : l.status === "SKIPPED" ? "gray" : "orange"}>{l.status.toLowerCase()}</Badge></div>
                  </div>
                ))}
                {!logs.length && <p className="p-6 text-center text-sm text-muted">Nothing sent yet.</p>}
              </Card>
            ),
          },
          ...(can(user, "notifications.send") ? [{ key: "p", label: "Promotional SMS", content: <BroadcastForm consented={consented} /> }] : []),
        ]}
      />
    </div>
  );
}
