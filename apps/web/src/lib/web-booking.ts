"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { WebBookingInput, WebBookingView } from "@just4kids/contracts";
import { apiRequest } from "@/lib/api/client";

// The booking website opened from the personal link in the WhatsApp bot's first message. Every screen, text and rule comes from the
// bot through the API; the page only shows the bot's options as buttons and forms.

const key = (token: string) => ["web-booking", token] as const;

/** The current screen. A link that is unknown or expired fails with LINK_EXPIRED. */
export function useWebBooking(token: string) {
  return useQuery({
    queryKey: key(token),
    queryFn: async ({ signal }) => (await apiRequest<{ view: WebBookingView }>(`/web-booking/${token}`, { signal })).view,
    // A screen is the bot's state: it changes only by answering it, never in the background.
    staleTime: Infinity, refetchOnWindowFocus: false, retry: false,
  });
}

/** Answers the current screen; the reply is the next screen. */
export function useWebBookingAnswer(token: string) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (input: WebBookingInput) => (await apiRequest<{ view: WebBookingView }>(`/web-booking/${token}`, { method: "POST", body: input })).view,
    onSuccess: view => { queries.setQueryData(key(token), view); },
  });
}

/** Opens the start again (after a request was sent): the bot's language list. */
export function useWebBookingRestart(token: string) {
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: key(token) });
}

export const barberPhotoUrl = (token: string, barberId: string) => `/api/web-booking/${token}/barbers/${barberId}/photo`;

// The main menu's home price list (2) and salon service (3) are sent as photos in the WhatsApp chat only.
export const WHATSAPP_ONLY_MENU_CHOICES = new Set([2, 3]);

// The page's own words, around the bot's texts. Before a language is chosen, both are shown.
export type WebLanguage = "en" | "ar";
export const webBookingText = {
  en: {
    title: "Book a visit", loading: "Loading…", back: "Back", next: "Next", startAgain: "Back to the start", tryAgain: "Try again",
    expired: "This link has expired. Send us a message on WhatsApp for a new link.", failed: "Could not connect. Check your internet and try again.",
    searchArea: "Search for your area", noArea: "No area matches", fewer: "Fewer", more: "More",
    home: { block: "Block", street: "Street", houseNumber: "House", buildingName: "Building", avenue: "Avenue", floor: "Floor", apartment: "Apartment", gate: "Gate", blueNumber: "Blue number" },
    hospital: { wing: "Wing", floor: "Floor", room: "Room" },
    optional: "optional", mapsUrl: "Google Maps link", secondPhone: "2nd mobile number", houseOrBuilding: "Fill in the house or the building.", photoOf: (name: string) => `Photo of ${name}`,
  },
  ar: {
    title: "حجز موعد", loading: "جارٍ التحميل…", back: "رجوع", next: "التالي", startAgain: "العودة للبداية", tryAgain: "حاول مرة أخرى",
    expired: "انتهت صلاحية هذا الرابط. أرسل لنا رسالة على واتساب لتحصل على رابط جديد.", failed: "تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.",
    searchArea: "ابحث عن منطقتك", noArea: "لا توجد منطقة بهذا الاسم", fewer: "أقل", more: "أكثر",
    home: { block: "القطعة", street: "الشارع", houseNumber: "المنزل", buildingName: "البناية", avenue: "الجادة", floor: "الدور", apartment: "الشقة", gate: "البوابة", blueNumber: "الرقم الآلي" },
    hospital: { wing: "الجناح", floor: "الدور", room: "الغرفة" },
    optional: "اختياري", mapsUrl: "رابط خرائط Google", secondPhone: "رقم الجوال الثاني", houseOrBuilding: "اكتب رقم المنزل أو اسم البناية.", photoOf: (name: string) => `صورة ${name}`,
  },
} as const;
