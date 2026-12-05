"use client";

import { Car, TriangleAlert } from "lucide-react";
import type { BookingTravel } from "@/lib/api/types";
import { useTravelCheck } from "@/lib/api/hooks";
import { cn } from "@/lib/utils";

const hours = (minutes: number) => `${minutes / 60} h`;

/** The travel before a reservation on the schedule (from the barber's visit before it, or base), marked when it runs into that visit. */
export function TravelChip({ travel, className }: { travel: BookingTravel | undefined; className?: string }) {
  if (!travel || (travel.minutes === 0 && !travel.clash)) return null;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5 text-xs", className)}>
      {travel.minutes > 0 ? <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-muted-foreground" data-numeric><Car className="size-3.5" aria-hidden />Travel {hours(travel.minutes)} · from {travel.from}</span> : null}
      {travel.clash ? <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 font-medium text-destructive"><TriangleAlert className="size-3.5" aria-hidden />Travel overlaps the visit before</span> : null}
    </span>
  );
}

export type PlannedVisit = { employeeId: string; date: string; startTime: string; endTime: string; area: string; bookingId?: string };

/** Warns, before saving, that a visit leaves too little travel time in the barber's day; saving stays allowed. */
export function TravelWarning({ visit }: { visit: PlannedVisit | null }) {
  const check = useTravelCheck(visit);
  if (!check.data || check.data.fits) return null;
  return (
    <p role="status" className="flex items-start gap-2 rounded-md border border-sun/40 bg-sun/10 px-3 py-2 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>Travel does not fit: this visit needs {hours(check.data.minutes)} of travel from the barber&apos;s visit before it, or leaves too little before the next one. You can still save it.</span>
    </p>
  );
}
