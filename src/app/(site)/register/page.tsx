import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { AuthForm } from "@/components/site/forms";

export const metadata: Metadata = { title: "Create account", robots: { index: false } };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await getCurrentUser()) redirect("/account");
  return (
    <div className="container-x flex justify-center py-12">
      <div className="w-full max-w-sm">
        <h1 className="h-display text-2xl">Create your account</h1>
        <p className="mb-6 mt-1 text-sm text-muted">Earlier guest bookings with the same mobile number will appear in your account automatically.</p>
        <AuthForm mode="register" next={next} />
        <p className="mt-6 text-center text-sm text-muted">Already have an account? <Link href="/login" className="font-semibold text-neon">Sign in</Link></p>
      </div>
    </div>
  );
}
