import Link from "next/link";
import { pageGuard } from "@/server/admin/guard";
import { db } from "@/lib/db";
import { ensureIntegrationRows, publicIntegrationView } from "@/integrations/registry";
import { Badge, Card, PageHeader, buttonClass } from "@/components/ui";
import { Tabs } from "@/components/admin/tabs";
import { ApiKeys, IntegrationCards } from "@/components/admin/integrations";
import { EntityPage } from "@/components/admin/entity-page";
import { formatDateTime } from "@/lib/time";
import { PERMISSIONS, type PermissionKey } from "@/lib/permissions";

export const metadata = { title: "API & Integrations" };

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ provider?: string; failed?: string }> }) {
  await pageGuard("integrations.manage");
  const sp = await searchParams;
  await ensureIntegrationRows();
  const [items, logs, keys] = await Promise.all([
    publicIntegrationView(),
    db.apiLog.findMany({ where: { ...(sp.provider ? { provider: sp.provider } : {}), ...(sp.failed ? { success: false } : {}) }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.apiKey.findMany({ orderBy: { createdAt: "desc" } }),
  ]);
  const providers = [...new Set(items.map((i) => i.key))];
  return (
    <div>
      <PageHeader title="API & Integrations" subtitle="Provider adapters, credentials, health, request logs, webhooks and API keys" actions={<Link href="/developers" className={buttonClass("secondary", "md")}>API docs</Link>} />
      <Tabs
        tabs={[
          { key: "i", label: "Integrations", content: <IntegrationCards items={JSON.parse(JSON.stringify(items))} /> },
          {
            key: "l",
            label: "API logs",
            content: (
              <div>
                <div className="mb-3 flex flex-wrap gap-2 text-sm">
                  <Link href="?" className={buttonClass(!sp.provider && !sp.failed ? "primary" : "secondary", "sm")}>All</Link>
                  <Link href="?failed=1" className={buttonClass(sp.failed ? "primary" : "secondary", "sm")}>Failures</Link>
                  {providers.map((p) => <Link key={p} href={`?provider=${p}`} className={buttonClass(sp.provider === p ? "primary" : "secondary", "sm")}>{p}</Link>)}
                </div>
                <Card className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-xs">
                    <thead className="border-b border-line/70 text-left text-muted"><tr><th className="px-3 py-2">Time</th><th className="px-3 py-2">Provider</th><th className="px-3 py-2">Action</th><th className="px-3 py-2">Method</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">ms</th><th className="px-3 py-2">Retry</th><th className="px-3 py-2">Error / request ID</th></tr></thead>
                    <tbody className="divide-y divide-line/50">
                      {logs.map((l) => (
                        <tr key={l.id}>
                          <td className="whitespace-nowrap px-3 py-2">{formatDateTime(l.createdAt)}</td>
                          <td className="px-3 py-2">{l.provider}</td>
                          <td className="max-w-[200px] truncate px-3 py-2" title={l.endpoint}>{l.action}</td>
                          <td className="px-3 py-2">{l.method}</td>
                          <td className="px-3 py-2"><Badge tone={l.success ? "green" : "red"}>{l.statusCode ?? "—"}</Badge></td>
                          <td className="px-3 py-2 tabular-nums">{l.durationMs}</td>
                          <td className="px-3 py-2">{l.retryCount}</td>
                          <td className="max-w-[260px] truncate px-3 py-2 text-muted" title={l.error ?? l.requestId}>{l.error ?? l.requestId}</td>
                        </tr>
                      ))}
                      {!logs.length && <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">No API calls logged yet.</td></tr>}
                    </tbody>
                  </table>
                </Card>
                <p className="mt-2 text-xs text-muted">Credentials, tokens and passwords are redacted before logging. Showing the latest 100 entries.</p>
              </div>
            ),
          },
          { key: "w", label: "Webhooks", content: <EntityPage entity="webhooks" description="Signed outgoing POSTs (X-Signature = HMAC-SHA256 of the body, base64url) for booking.created, booking.status_changed, payment.recorded and footage.ready." /> },
          { key: "k", label: "API keys", content: <ApiKeys keys={JSON.parse(JSON.stringify(keys.map(({ keyHash: _h, ...k }) => k)))} scopes={(Object.keys(PERMISSIONS) as PermissionKey[]).map((k) => ({ key: k, label: PERMISSIONS[k][1] }))} /> },
        ]}
      />
    </div>
  );
}
