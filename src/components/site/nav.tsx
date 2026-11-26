"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarCheck, Gamepad2, Home, Trophy, User } from "lucide-react";
import { cn } from "@/components/ui";

type Labels = { home: string; book: string; gaming: string; events: string; account: string; facilities: string; pricing: string; gallery: string; contact: string; bookTurf: string; signIn: string; myBookings: string };

export function TopNav({ name, labels, signedIn, lang }: { name: string; labels: Labels; signedIn: boolean; lang: string }) {
  const path = usePathname();
  const router = useRouter();
  const links = [
    ["/facilities", labels.facilities],
    ["/gaming", labels.gaming],
    ["/pricing", labels.pricing],
    ["/events", labels.events],
    ["/gallery", labels.gallery],
    ["/contact", labels.contact],
  ];
  const switchLang = () => {
    document.cookie = `tz_lang=${lang === "bn" ? "en" : "bn"}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  };
  return (
    <header className="sticky top-0 z-50 border-b border-white/5 bg-bg/75 backdrop-blur-xl">
      <div className="container-x flex h-16 items-center justify-between gap-4">
        <Link href="/" className="focus-ring flex items-center gap-2.5 rounded-lg">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-neon text-neon-ink">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="M12 5v14M3 10h3v4H3M21 10h-3v4h3" />
            </svg>
          </span>
          <span className="h-display text-[15px] leading-tight">{name}</span>
        </Link>
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {links.map(([href, label]) => (
            <Link key={href} href={href} className={cn("focus-ring rounded-lg px-3 py-2 text-sm font-medium transition", path.startsWith(href) ? "text-ink" : "text-muted hover:text-ink")}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <button onClick={switchLang} className="focus-ring h-9 rounded-lg px-2.5 text-sm font-semibold text-muted hover:text-ink" aria-label="Switch language">
            {lang === "bn" ? "EN" : "বাং"}
          </button>
          <Link href={signedIn ? "/account" : "/login"} className="focus-ring hidden h-9 items-center rounded-lg px-3 text-sm font-medium text-muted hover:text-ink sm:inline-flex">
            {signedIn ? labels.myBookings : labels.signIn}
          </Link>
          <Link href="/book" className="focus-ring hidden h-10 items-center rounded-xl bg-neon px-4 text-sm font-semibold text-neon-ink shadow-glow transition hover:brightness-110 sm:inline-flex">
            {labels.bookTurf}
          </Link>
        </div>
      </div>
    </header>
  );
}

/** App-style bottom tab bar on phones. */
export function BottomNav({ labels }: { labels: Labels }) {
  const path = usePathname();
  const tabs = [
    { href: "/", label: labels.home, icon: Home, match: (p: string) => p === "/" },
    { href: "/book", label: labels.book, icon: CalendarCheck, match: (p: string) => p.startsWith("/book") },
    { href: "/gaming", label: labels.gaming, icon: Gamepad2, match: (p: string) => p.startsWith("/gaming") },
    { href: "/events", label: labels.events, icon: Trophy, match: (p: string) => p.startsWith("/events") },
    { href: "/account", label: labels.account, icon: User, match: (p: string) => p.startsWith("/account") || p.startsWith("/login") },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-white/5 bg-bg/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="App">
      <ul className="grid grid-cols-5">
        {tabs.map(({ href, label, icon: Icon, match }) => {
          const active = match(path);
          return (
            <li key={href}>
              <Link href={href} className={cn("focus-ring flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium", active ? "text-neon" : "text-muted")} aria-current={active ? "page" : undefined}>
                <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.4 : 1.8} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
