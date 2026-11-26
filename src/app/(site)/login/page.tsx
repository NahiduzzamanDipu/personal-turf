import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { AuthForm } from "@/components/site/forms";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const u = await getCurrentUser();
  if (u) redirect(u.isStaff ? "/admin" : "/account");
  return (
    <div className="container-x flex justify-center py-12">
      <div className="w-full max-w-sm">
        <h1 className="h-display text-2xl">Welcome back</h1>
        <p className="mb-6 mt-1 text-sm text-muted">Sign in to see your bookings and request match footage. Staff use the same page.</p>
        <AuthForm mode="login" next={next} />
        <p className="mt-6 text-center text-sm text-muted">New here? <Link href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-neon">Create an account</Link></p>
        <p className="mt-2 text-center text-sm text-muted">Booked as a guest? <Link href="/booking/lookup" className="font-semibold text-neon">Find your booking</Link></p>
      </div>
    </div>
  );
}
