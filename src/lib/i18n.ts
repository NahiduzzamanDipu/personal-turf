import { cookies } from "next/headers";

export type Lang = "en" | "bn";
export const LANG_COOKIE = "tz_lang";

const dict = {
  en: {
    home: "Home", book: "Book", gaming: "Gaming", events: "Events", account: "Account", facilities: "Facilities", pricing: "Pricing",
    gallery: "Gallery", about: "About", contact: "Contact", bookTurf: "Book Turf", exploreFacilities: "Explore Facilities", signIn: "Sign in",
    myBookings: "My bookings", directions: "Get directions", todaysAvailability: "Today's availability", from: "from", perHour: "/hr",
    findBooking: "Find a booking",
  },
  bn: {
    home: "হোম", book: "বুক", gaming: "গেমিং", events: "ইভেন্ট", account: "অ্যাকাউন্ট", facilities: "সুবিধাসমূহ", pricing: "মূল্য",
    gallery: "গ্যালারি", about: "আমাদের সম্পর্কে", contact: "যোগাযোগ", bookTurf: "টার্ফ বুক করুন", exploreFacilities: "সুবিধা দেখুন", signIn: "সাইন ইন",
    myBookings: "আমার বুকিং", directions: "দিকনির্দেশনা", todaysAvailability: "আজকের স্লট", from: "শুরু", perHour: "/ঘণ্টা",
    findBooking: "বুকিং খুঁজুন",
  },
} as const;
export type Dict = Record<keyof (typeof dict)["en"], string>;

export async function getLang(): Promise<Lang> {
  const c = (await cookies()).get(LANG_COOKIE)?.value;
  return c === "bn" ? "bn" : "en";
}

export async function getDict(): Promise<Dict> {
  return dict[await getLang()];
}
