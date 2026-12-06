import { describe, expect, it } from "vitest";
import type { Booking } from "@/lib/api/types";
import { dailyBarberReport } from "@/lib/reports";

const lenny = { id: "1b2c3d4e-5f60-4718-9a2b-3c4d5e6f7a8b", displayName: "Lenny" };
const adam = { id: "2c3d4e5f-6071-4829-8b3c-4d5e6f7a8b9c", displayName: "Adam" };

let next = 0;
function booking(employee: typeof lenny, startTime: string, endTime: string, visitStatus: Booking["visitStatus"], counts: { adult?: number; child?: number; special?: number } = {}): Booking {
  next += 1;
  return {
    id: `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`, reference: `J4K-${next}`, employeeId: employee.id, employee, date: "2026-12-06", startTime, endTime, visitStatus,
    adultCount: counts.adult ?? 0, childCount: counts.child ?? 1, specialChildCount: counts.special ?? 0,
  } as Booking;
}

describe("daily barber report", () => {
  it("groups the day's reservations by barber, by name, each in start-time order", () => {
    const late = booking(lenny, "18:00", "19:00", "booked");
    const early = booking(lenny, "10:00", "11:00", "completed");
    const other = booking(adam, "12:00", "13:00", "booked");
    const report = dailyBarberReport([late, other, early]);
    expect(report.barbers.map(barber => barber.displayName)).toEqual(["Adam", "Lenny"]);
    expect(report.barbers[1]!.bookings.map(item => item.startTime)).toEqual(["10:00", "18:00"]);
  });

  it("counts statuses, haircuts and hours, leaving cancelled and no-show visits out of the work", () => {
    const report = dailyBarberReport([
      booking(lenny, "10:00", "11:00", "completed", { adult: 1, child: 2, special: 1 }),
      booking(lenny, "12:00", "13:30", "booked", { child: 1 }),
      booking(lenny, "14:00", "15:00", "cancelled", { child: 3 }),
      booking(lenny, "16:00", "17:00", "no_show", { adult: 2, child: 0 }),
      booking(lenny, "09:00", "20:00", "arrived", { child: 1 }),
    ]);
    expect(report.barbers[0]!.summary).toEqual({
      reservations: 5,
      statuses: { booked: 1, arrived: 1, completed: 1, cancelled: 1, no_show: 1 },
      haircuts: { adult: 1, child: 4, special: 1 },
      completedHaircuts: { adult: 1, child: 2, special: 1 },
      reservedMinutes: 60 + 90 + 660,
      firstStart: "09:00", lastEnd: "20:00",
    });
  });

  it("totals the whole day across barbers", () => {
    const report = dailyBarberReport([booking(lenny, "10:00", "11:00", "booked"), booking(adam, "11:00", "12:00", "completed", { adult: 1, child: 0 })]);
    expect(report.totals).toMatchObject({ reservations: 2, haircuts: { adult: 1, child: 1, special: 0 }, reservedMinutes: 120, firstStart: "10:00", lastEnd: "12:00" });
  });

  it("has no working hours when every visit was cancelled", () => {
    const report = dailyBarberReport([booking(lenny, "10:00", "11:00", "cancelled")]);
    expect(report.barbers[0]!.summary).toMatchObject({ reservations: 1, reservedMinutes: 0, firstStart: null, lastEnd: null });
  });

  it("is empty for a day without reservations", () => {
    expect(dailyBarberReport([])).toEqual({ barbers: [], totals: expect.objectContaining({ reservations: 0, firstStart: null }) });
  });
});
