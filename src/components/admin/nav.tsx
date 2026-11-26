"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3, Bell, Building2, CalendarDays, Camera, ClipboardList, Cpu, CreditCard, Gamepad2, Image as ImageIcon, LayoutDashboard, Menu,
  MessageSquare, PanelLeftClose, PanelLeftOpen, Plug, ScrollText, Settings, ShieldCheck, Tag, Ticket, Trophy, Users, Wallet, X,
} from "lucide-react";
import { cn } from "@/components/ui";
import { LogoutButton } from "@/components/site/logout";

export type NavItem = { href: string; label: string; icon: string; perm: string | string[] };

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard, bookings: ClipboardList, calendar: CalendarDays, facilities: Building2, gaming: Gamepad2, games: Cpu, setups: Gamepad2,
  customers: Users, payments: Wallet, cctv: Camera, sms: MessageSquare, integrations: Plug, pricing: CreditCard, offers: Tag, events: Trophy,
  gallery: ImageIcon, reports: BarChart3, staff: ShieldCheck, notifications: Bell, settings: Settings, audit: ScrollText, ticket: Ticket,
};

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: "dashboard", perm: "dashboard.view" },
  { href: "/admin/bookings", label: "Bookings", icon: "bookings", perm: "bookings.view" },
  { href: "/admin/calendar", label: "Booking Calendar", icon: "calendar", perm: ["bookings.view", "gaming.view"] },
  { href: "/admin/facilities", label: "Turfs & Facilities", icon: "facilities", perm: "facilities.manage" },
  { href: "/admin/gaming", label: "Gaming Zone", icon: "gaming", perm: "gaming.view" },
  { href: "/admin/games", label: "Games", icon: "games", perm: "gaming.manage_catalog" },
  { href: "/admin/setups", label: "Gaming Setups", icon: "setups", perm: "gaming.manage_catalog" },
  { href: "/admin/customers", label: "Customers", icon: "customers", perm: "customers.view" },
  { href: "/admin/payments", label: "Payments", icon: "payments", perm: "payments.view" },
  { href: "/admin/cctv", label: "CCTV & Footage", icon: "cctv", perm: ["cctv.requests", "cctv.devices"] },
  { href: "/admin/sms", label: "SMS Management", icon: "sms", perm: "sms.manage" },
  { href: "/admin/integrations", label: "API & Integrations", icon: "integrations", perm: "integrations.manage" },
  { href: "/admin/pricing", label: "Pricing & Packages", icon: "pricing", perm: ["pricing.manage", "coupons.manage"] },
  { href: "/admin/offers", label: "Offers & Coupons", icon: "offers", perm: "coupons.manage" },
  { href: "/admin/events", label: "Events & Tournaments", icon: "events", perm: "events.manage" },
  { href: "/admin/gallery", label: "Gallery & Content", icon: "gallery", perm: "content.manage" },
  { href: "/admin/reports", label: "Reports", icon: "reports", perm: "reports.view" },
  { href: "/admin/staff", label: "Staff & Roles", icon: "staff", perm: "staff.manage" },
  { href: "/admin/notifications", label: "Notifications", icon: "notifications", perm: ["notifications.send", "sms.manage"] },
  { href: "/admin/settings", label: "Settings", icon: "settings", perm: "settings.manage" },
  { href: "/admin/audit", label: "Audit Logs", icon: "audit", perm: "audit.view" },
];

export function AdminShell({ items, user, business, unread, children }: { items: NavItem[]; user: { name: string; role: string }; business: string; unread: number; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("tz_nav_collapsed") === "1");
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => setOpen(false), [path]);
  const toggleCollapsed = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem("tz_nav_collapsed", c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });
  };
  const active = (href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));

  const nav = (mini: boolean) => (
    <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Admin">
      <ul className="space-y-0.5">
        {items.map((i) => {
          const Icon = ICONS[i.icon] ?? LayoutDashboard;
          return (
            <li key={i.href}>
              <Link href={i.href} title={mini ? i.label : undefined} className={cn("focus-ring flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition", active(i.href) ? "bg-neon/10 text-neon" : "text-muted hover:bg-white/[0.04] hover:text-ink", mini && "justify-center px-0")} aria-current={active(i.href) ? "page" : undefined}>
                <Icon className="h-[18px] w-[18px] shrink-0" />
                {!mini && <span className="truncate">{i.label}</span>}
                {!mini && i.href === "/admin/notifications" && unread > 0 && <span className="ml-auto rounded-full bg-neon px-1.5 text-[11px] font-semibold text-neon-ink">{unread}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );

  const brand = (mini: boolean) => (
    <div className={cn("flex h-16 items-center gap-2.5 border-b border-line/60 px-4", mini && "justify-center px-0")}>
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-neon text-xs font-bold text-neon-ink">{business.slice(0, 2).toUpperCase()}</span>
      {!mini && <div className="min-w-0"><p className="truncate text-sm font-semibold">{business}</p><p className="text-[11px] text-muted">Management</p></div>}
    </div>
  );

  return (
    <div className="min-h-dvh lg:flex">
      {/* Desktop sidebar */}
      <aside className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line/60 bg-surface/60 transition-[width] lg:flex", collapsed ? "w-[68px]" : "w-64")}>
        {brand(collapsed)}
        {nav(collapsed)}
        <div className={cn("flex items-center gap-2 border-t border-line/60 p-3", collapsed && "flex-col")}>
          {!collapsed && <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{user.name}</p><p className="text-xs text-muted">{user.role}</p></div>}
          <button onClick={toggleCollapsed} className="focus-ring grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-ink" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>{collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}</button>
          <LogoutButton compact />
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-line/60 bg-bg/90 px-3 backdrop-blur-xl lg:hidden">
        <button onClick={() => setOpen(true)} className="focus-ring grid h-10 w-10 place-items-center rounded-lg" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
        <p className="truncate text-sm font-semibold">{items.find((i) => active(i.href))?.label ?? business}</p>
        <Link href="/admin/notifications" className="focus-ring relative grid h-10 w-10 place-items-center rounded-lg" aria-label="Notifications"><Bell className="h-5 w-5" />{unread > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-neon" />}</Link>
      </header>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 animate-fade-in flex-col bg-surface">
            <div className="flex items-center justify-between pr-2">{brand(false)}<button onClick={() => setOpen(false)} className="focus-ring grid h-10 w-10 place-items-center rounded-lg" aria-label="Close menu"><X className="h-5 w-5" /></button></div>
            {nav(false)}
            <div className="flex items-center gap-2 border-t border-line/60 p-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{user.name}</p><p className="text-xs text-muted">{user.role}</p></div><LogoutButton compact /></div>
          </aside>
        </div>
      )}

      <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{children}</main>
    </div>
  );
}
