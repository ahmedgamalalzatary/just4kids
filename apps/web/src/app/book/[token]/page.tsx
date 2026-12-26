"use client";

import { useParams } from "next/navigation";
import { WebBookingScreen } from "@/components/web-booking";

/** The booking website, opened from the personal link in the WhatsApp bot's first message. */
export default function BookPage() {
  const { token } = useParams<{ token: string }>();
  return <WebBookingScreen token={token} />;
}
