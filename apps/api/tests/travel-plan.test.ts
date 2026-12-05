import { describe, expect, it } from "vitest";
import { fitsTravel, planDay, travelMinutes } from "../src/modules/travel/travel.service.js";
import type { TravelSettings } from "../src/modules/travel/travel.service.js";

// Salwa (Hawalli), Fintas (Ahmadi), Doha (Capital), Mystery (no governorate); the Fahahel branch is in Ahmadi.
const settings: TravelSettings = {
  areaIds: new Map([["salwa", "salwa"], ["fintas", "fintas"], ["doha", "doha"], ["mystery", "mystery"], ["mangaf", "mangaf"]]),
  areaGovernorates: new Map([["salwa", "H"], ["fintas", "A"], ["doha", "C"], ["mangaf", "A"]]),
  branchGovernorates: new Map([["fahahel", "A"]]),
  governorateTimes: new Map([["A|H", 120], ["C|H", 60], ["A|C", 120], ["A|A", 30]]),
  areaTimes: new Map([["fintas|mangaf", 0]]),
  bases: new Map([["lenny", { kind: "branch", id: "fahahel" }]]),
};
const area = (name: string) => ({ kind: "area" as const, id: name });

describe("travel time between two places", () => {
  it("uses an area override first, then the governorate table the same both ways", () => {
    expect(travelMinutes(area("fintas"), area("mangaf"), settings)).toBe(0);
    expect(travelMinutes(area("salwa"), area("fintas"), settings)).toBe(120);
    expect(travelMinutes(area("fintas"), area("salwa"), settings)).toBe(120);
    expect(travelMinutes(area("doha"), area("salwa"), settings)).toBe(60);
    expect(travelMinutes({ kind: "branch", id: "fahahel" }, area("fintas"), settings)).toBe(30);
  });
  it("counts 0 for a missing place, governorate or pair", () => {
    expect(travelMinutes(null, area("salwa"), settings)).toBe(0);
    expect(travelMinutes(area("mystery"), area("salwa"), settings)).toBe(0);
    expect(travelMinutes(area("salwa"), area("salwa"), settings)).toBe(0);
  });
});

describe("a barber's day", () => {
  const a = { id: "a", startTime: "12:00", endTime: "13:00", area: "Salwa" };
  const b = { id: "b", startTime: "21:00", endTime: "22:00", area: "Fintas" };
  it("counts each visit's travel from the visit before it, and the first from the barber's base", () => {
    const plan = planDay([b, a], "lenny", settings);
    // The first visit comes from the Fahahel branch (Ahmadi) to Salwa (Hawalli).
    expect(plan.get("a")).toEqual({ minutes: 120, from: "10:00", clash: false });
    expect(plan.get("b")).toEqual({ minutes: 120, from: "19:00", clash: false });
    expect(planDay([a], "nobody", settings).get("a")).toEqual({ minutes: 0, from: "12:00", clash: false });
  });
  it("matches area names without case or extra spaces, and marks travel that runs into the visit before", () => {
    const close = { id: "c", startTime: "14:00", endTime: "15:00", area: " FINTAS " };
    expect(planDay([a, close], "nobody", settings).get("c")).toEqual({ minutes: 120, from: "12:00", clash: true });
  });
  it("recalculates the next visit's travel from a visit put in between", () => {
    const c = { id: "c", startTime: "16:00", endTime: "17:00", area: "Doha" };
    const plan = planDay([a, b, c], "nobody", settings);
    expect(plan.get("c")).toEqual({ minutes: 60, from: "15:00", clash: false });
    expect(plan.get("b")).toEqual({ minutes: 120, from: "19:00", clash: false });
  });
});

describe("whether a new visit fits the travel", () => {
  const a = { id: "a", startTime: "12:00", endTime: "13:00", area: "Salwa" };
  const b = { id: "b", startTime: "21:00", endTime: "22:00", area: "Fintas" };
  it("needs its own travel after the visit before, and the next visit's travel after it", () => {
    expect(fitsTravel({ id: "new", startTime: "14:00", endTime: "15:00", area: "Doha" }, [a, b], "nobody", settings)).toEqual({ fits: true, minutes: 60 });
    // Doha needs an hour from Salwa, so 13:30 is too early.
    expect(fitsTravel({ id: "new", startTime: "13:30", endTime: "14:30", area: "Doha" }, [a, b], "nobody", settings)).toEqual({ fits: false, minutes: 60 });
    // Fintas needs two hours from Doha, so a Doha visit ending at 20:00 leaves too little.
    expect(fitsTravel({ id: "new", startTime: "19:00", endTime: "20:00", area: "Doha" }, [a, b], "nobody", settings)).toEqual({ fits: false, minutes: 60 });
  });
  it("ignores a clash elsewhere in the day, and the visit itself when it is being moved", () => {
    const clash = { id: "x", startTime: "13:30", endTime: "14:00", area: "Fintas" };
    expect(fitsTravel({ id: "new", startTime: "19:00", endTime: "19:30", area: "Fintas" }, [a, clash, b], "nobody", settings).fits).toBe(true);
    expect(fitsTravel({ ...a, startTime: "12:30", endTime: "13:30" }, [a, b], "nobody", settings).fits).toBe(true);
  });
});
