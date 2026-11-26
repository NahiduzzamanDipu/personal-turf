import type { Metadata, Viewport } from "next";
import { Hind_Siliguri, Manrope, Sora } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ui/client";
import { getBusiness } from "@/lib/settings";
import { getLang } from "@/lib/i18n";

const sans = Manrope({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const display = Sora({ subsets: ["latin"], variable: "--font-display", weight: ["500", "600", "700"], display: "swap" });
const bn = Hind_Siliguri({ subsets: ["bengali", "latin"], variable: "--font-bn", weight: ["400", "500", "600", "700"], display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const b = await getBusiness();
  const base = process.env.APP_URL ?? "http://localhost:3000";
  return {
    metadataBase: new URL(base),
    title: { default: `${b["business.name"]} — Turf booking & gaming zone in Dhaka`, template: `%s · ${b["business.name"]}` },
    description: `${b["business.tagline"]} Book football turf slots and PS5, racing sim and VR sessions online in Dhaka. Instant SMS confirmation.`,
    openGraph: { type: "website", siteName: b["business.name"], locale: "en_BD", images: ["/media/turf-night.svg"] },
    twitter: { card: "summary_large_image" },
    alternates: { canonical: "/" },
  };
}

export const viewport: Viewport = { themeColor: "#07090d", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} className={`${sans.variable} ${display.variable} ${bn.variable}`}>
      <body className="min-h-dvh">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
