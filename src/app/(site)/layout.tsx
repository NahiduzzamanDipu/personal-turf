import { BottomNav, TopNav } from "@/components/site/nav";
import { Footer } from "@/components/site/footer";
import { getBusiness } from "@/lib/settings";
import { getDict, getLang } from "@/lib/i18n";
import { getCurrentUser } from "@/lib/auth";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [b, t, lang, user] = await Promise.all([getBusiness(), getDict(), getLang(), getCurrentUser()]);
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-lg focus:bg-neon focus:px-3 focus:py-2 focus:text-neon-ink">Skip to content</a>
      <TopNav name={b["business.name"]} labels={t} signedIn={!!user} lang={lang} />
      <main id="main" className="pb-20 lg:pb-0">{children}</main>
      <Footer />
      <BottomNav labels={t} />
    </>
  );
}
