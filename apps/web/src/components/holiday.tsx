"use client";

import { TriangleAlert } from "lucide-react";
import { useHolidays } from "@/lib/api/hooks";

/** Warns that the chosen day is a holiday, with the message WhatsApp clients get; staff can still save the reservation. */
export function HolidayWarning({ date }: { date: string }) {
  const holidays = useHolidays();
  const holiday = holidays.data?.find(item => item.date === date);
  if (!holiday) return null;
  return (
    <div role="status" className="flex items-start gap-2 rounded-md border border-sun/40 bg-sun/10 px-3 py-2 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="grid gap-1">
        <span>This day is a holiday. You can still save the reservation. WhatsApp clients get this message:</span>
        <span dir="rtl" lang="ar">{holiday.messageAr}</span>
        {holiday.messageEn ? <span dir="ltr">{holiday.messageEn}</span> : null}
      </div>
    </div>
  );
}
