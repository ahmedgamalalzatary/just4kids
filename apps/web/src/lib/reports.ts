import { z } from "zod";
import { bookingTrackingQuerySchema, reportDateBasisSchema, TRACKING_MAX_DAYS, trackingPeriod, visitStatusSchema } from "@just4kids/contracts";
import type { ReportDateBasis, VisitStatus } from "@just4kids/contracts";
import type { Booking } from "@/lib/api/types";
import { windowMinutes } from "@/lib/kuwait-time";

export type ReportFilters = {
  dateBasis: ReportDateBasis; from: string; to: string; branchId: string; employeeId: string; clientId: string; status: VisitStatus | ""; q: string;
};

export const emptyReportFilters: ReportFilters = { dateBasis: "visit_date", from: "", to: "", branchId: "", employeeId: "", clientId: "", status: "", q: "" };

export function trackingFilters(filters: ReportFilters): ReportFilters {
  return { ...emptyReportFilters, from: filters.from, to: filters.to, employeeId: filters.employeeId, clientId: filters.clientId };
}

/** The tracking report's period as the API applies it: the current Kuwait week, or 7 days from a lone bound. */
export function withTrackingPeriod(filters: ReportFilters, now: Date = new Date()): ReportFilters {
  return { ...filters, ...trackingPeriod({ from: filters.from || undefined, to: filters.to || undefined }, now) };
}

export function trackingRangeError(from: string, to: string): string | undefined {
  return rangeError(from, to) ?? (from && to && !bookingTrackingQuerySchema.safeParse({ from, to }).success ? `Period cannot exceed ${TRACKING_MAX_DAYS} days` : undefined);
}

const date = z.iso.date();
const uuid = z.uuid();
const pick = <T>(schema: z.ZodType<T>, value: string | null, fallback: T): T => {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : fallback;
};

/** Reads report filters from the address, dropping malformed values. Branch, barber, and client filters are administrator-only. */
export function readReportFilters(params: Pick<URLSearchParams, "get">, isAdmin: boolean): ReportFilters {
  const q = (params.get("q") ?? "").trim();
  return {
    dateBasis: pick(reportDateBasisSchema, params.get("dateBasis"), "visit_date"),
    from: pick(date, params.get("from"), ""), to: pick(date, params.get("to"), ""),
    branchId: isAdmin ? pick(uuid, params.get("branchId"), "") : "",
    employeeId: isAdmin ? pick(uuid, params.get("employeeId"), "") : "",
    clientId: isAdmin ? pick(uuid, params.get("clientId"), "") : "",
    status: pick(visitStatusSchema, params.get("status"), ""),
    q: q.length <= 120 ? q : "",
  };
}

/** The address query for non-default filters, or an empty string. */
export function reportSearch(filters: ReportFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value && !(key === "dateBasis" && value === "visit_date")) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function rangeError(from: string, to: string): string | undefined {
  return from && to && from > to ? "End date is before start date" : undefined;
}

type Haircuts = { adult: number; child: number; special: number };
export type DailySummary = {
  reservations: number; statuses: Record<VisitStatus, number>; haircuts: Haircuts; completedHaircuts: Haircuts;
  reservedMinutes: number; firstStart: string | null; lastEnd: string | null;
};

/** One day's totals; cancelled and no-show visits count as reservations but not as work (haircuts, hours, first and last time). */
function summarise(bookings: Booking[]): DailySummary {
  const summary: DailySummary = {
    reservations: bookings.length, statuses: { booked: 0, arrived: 0, completed: 0, cancelled: 0, no_show: 0 },
    haircuts: { adult: 0, child: 0, special: 0 }, completedHaircuts: { adult: 0, child: 0, special: 0 }, reservedMinutes: 0, firstStart: null, lastEnd: null,
  };
  const add = (into: Haircuts, booking: Booking) => { into.adult += booking.adultCount; into.child += booking.childCount; into.special += booking.specialChildCount; };
  for (const booking of bookings) {
    summary.statuses[booking.visitStatus] += 1;
    if (booking.visitStatus === "cancelled" || booking.visitStatus === "no_show") continue;
    add(summary.haircuts, booking);
    if (booking.visitStatus === "completed") add(summary.completedHaircuts, booking);
    summary.reservedMinutes += windowMinutes(booking.startTime, booking.endTime);
    if (summary.firstStart === null || booking.startTime < summary.firstStart) summary.firstStart = booking.startTime;
    if (summary.lastEnd === null || booking.endTime > summary.lastEnd) summary.lastEnd = booking.endTime;
  }
  return summary;
}

/** A day's reservations grouped by barber (by name), each barber's in start-time order, with per-barber and whole-day totals. */
export function dailyBarberReport(bookings: Booking[]) {
  const groups = new Map<string, Booking[]>();
  for (const booking of bookings) groups.set(booking.employeeId, [...groups.get(booking.employeeId) ?? [], booking]);
  const barbers = [...groups.entries()].map(([employeeId, list]) => {
    const sorted = [...list].sort((left, right) => left.startTime.localeCompare(right.startTime) || left.endTime.localeCompare(right.endTime));
    return { employeeId, displayName: sorted[0]!.employee.displayName, bookings: sorted, summary: summarise(sorted) };
  }).sort((left, right) => left.displayName.localeCompare(right.displayName) || left.employeeId.localeCompare(right.employeeId));
  return { barbers, totals: summarise(bookings) };
}

/** Reserved minutes as a rounded percentage of scheduled minutes; null when no schedule is known. */
export function utilisation(reservedMinutes: number, availableMinutes: number | null): number | null {
  return availableMinutes ? Math.round((reservedMinutes / availableMinutes) * 100) : null;
}
