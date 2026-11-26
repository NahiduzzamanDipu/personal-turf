import type { Metadata } from "next";
import { LookupForm } from "@/components/site/forms";

export const metadata: Metadata = { title: "Find a booking", robots: { index: false } };

export default async function LookupPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  return (
    <div className="container-x flex justify-center py-12">
      <div className="w-full max-w-sm">
        <h1 className="h-display text-2xl">Find your booking</h1>
        <p className="mb-6 mt-1 text-sm text-muted">Enter the booking ID from your SMS and the mobile number you booked with.</p>
        <LookupForm initialCode={code} />
      </div>
    </div>
  );
}
