import { describe, expect, it } from "vitest";
import { canEditBooking, isCorrection, isNewForBarber, visitActions } from "@/lib/visit-rules";

const booking = (visitStatus: "booked" | "arrived" | "completed" | "cancelled" | "no_show") => ({
  date: "2026-10-10", startTime: "10:00", endTime: "11:00", visitStatus,
});
const at = (kuwaitTime: string) => new Date(`2026-10-10T${kuwaitTime}:00.000+03:00`);

describe("visit rules", () => {
  it("offers arrival and completion only after the reserved start and no-show only after the end", () => {
    expect(visitActions(booking("booked"), at("09:59"))).toEqual([
      { status: "arrived", allowed: false }, { status: "completed", allowed: false }, { status: "no_show", allowed: false }, { status: "cancelled", allowed: true },
    ]);
    expect(visitActions(booking("booked"), at("10:00")).find(action => action.status === "arrived")?.allowed).toBe(true);
    expect(visitActions(booking("booked"), at("10:00")).find(action => action.status === "completed")?.allowed).toBe(true);
    expect(visitActions(booking("booked"), at("11:00")).find(action => action.status === "no_show")?.allowed).toBe(true);
  });

  it("offers completion from arrived and nothing from final states", () => {
    expect(visitActions(booking("arrived"), at("10:30")).map(action => action.status)).toEqual(["completed", "no_show", "cancelled"]);
    expect(visitActions(booking("completed"), at("12:00"))).toEqual([]);
    expect(visitActions(booking("cancelled"), at("12:00"))).toEqual([]);
    expect(visitActions(booking("no_show"), at("12:00"))).toEqual([]);
  });

  it("allows edits only for booked visits that have not started", () => {
    expect(canEditBooking(booking("booked"), at("09:59"))).toBe(true);
    expect(canEditBooking(booking("booked"), at("10:00"))).toBe(false);
    expect(canEditBooking(booking("arrived"), at("09:00"))).toBe(false);
  });

  it("flags anything started or finished as a correction the administrator can fix", () => {
    expect(isCorrection(booking("booked"), at("09:59"))).toBe(false);
    expect(isCorrection(booking("booked"), at("10:00"))).toBe(true);
    for (const status of ["arrived", "completed", "cancelled", "no_show"] as const) expect(isCorrection(booking(status), at("09:00"))).toBe(true);
  });

  it("shows the new-booking marker only to the barber, until they open the booking", () => {
    expect(isNewForBarber({ seenByBarberAt: null }, false)).toBe(true);
    expect(isNewForBarber({ seenByBarberAt: "2026-10-12T00:00:00.000Z" }, false)).toBe(false);
    expect(isNewForBarber({ seenByBarberAt: null }, true)).toBe(false);
    expect(isNewForBarber({ seenByBarberAt: "2026-10-12T00:00:00.000Z" }, true)).toBe(false);
  });
});
