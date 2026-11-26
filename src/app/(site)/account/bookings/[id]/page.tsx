import type { Metadata } from "next";
import BookingPage from "../../../booking/[id]/page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your booking", robots: { index: false } };

export default BookingPage;
