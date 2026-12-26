import type { Metadata } from "next";
import type { ReactNode } from "react";

// Each page is one client's personal link from WhatsApp: never indexed.
export const metadata: Metadata = { title: "Book a visit · حجز موعد", robots: { index: false, follow: false } };

export default function BookLayout({ children }: { children: ReactNode }) {
  return children;
}
