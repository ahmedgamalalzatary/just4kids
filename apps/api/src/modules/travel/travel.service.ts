// Travel between a barber's visits, from the dashboard's travel settings. Nothing is required: a missing place, governorate or pair is 0.
export type Place = { kind: "area" | "branch"; id: string };
export type TravelSettings = {
  // Area ids by name, trimmed and lower-cased: a reservation keeps only its area's name.
  areaIds: Map<string, string>;
  areaGovernorates: Map<string, string>;
  branchGovernorates: Map<string, string>;
  // Minutes by pair key (pairKey), the same both ways.
  governorateTimes: Map<string, number>;
  areaTimes: Map<string, number>;
  // Each barber's base, where the first visit of the day is counted from.
  bases: Map<string, Place>;
};
export type DayVisit = { id: string; startTime: string; endTime: string; area: string };
export type VisitTravel = { minutes: number; from: string; clash: boolean };

export const pairKey = (a: string, b: string) => (a <= b ? `${a}|${b}` : `${b}|${a}`);
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const toClock = (minutes: number) => { const value = Math.max(0, minutes); return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`; };

export function placeOfArea(name: string, settings: TravelSettings): Place | null {
  const id = settings.areaIds.get(name.trim().toLowerCase());
  return id ? { kind: "area", id } : null;
}

/** An area override for two areas comes first; otherwise the governorate table, by each place's governorate. */
export function travelMinutes(from: Place | null, to: Place | null, settings: TravelSettings) {
  if (!from || !to) return 0;
  if (from.kind === "area" && to.kind === "area" && from.id !== to.id) {
    const override = settings.areaTimes.get(pairKey(from.id, to.id));
    if (override !== undefined) return override;
  }
  const governorate = (place: Place) => (place.kind === "area" ? settings.areaGovernorates : settings.branchGovernorates).get(place.id);
  const a = governorate(from), b = governorate(to);
  return a && b ? settings.governorateTimes.get(pairKey(a, b)) ?? 0 : 0;
}

/**
 * Each visit's travel, in time order: from the visit before it, or from the barber's base for the first.
 * from is when the travel starts; clash is true when it starts before the visit before it ends.
 */
export function planDay(visits: DayVisit[], barberId: string, settings: TravelSettings) {
  const plan = new Map<string, VisitTravel>();
  let place: Place | null = settings.bases.get(barberId) ?? null, end: number | null = null;
  for (const visit of [...visits].sort((x, y) => x.startTime.localeCompare(y.startTime) || x.id.localeCompare(y.id))) {
    const here = placeOfArea(visit.area, settings), minutes = travelMinutes(place, here, settings), start = toMinutes(visit.startTime) - minutes;
    plan.set(visit.id, { minutes, from: toClock(start), clash: end !== null && start < end });
    place = here;
    end = Math.max(end ?? 0, toMinutes(visit.endTime));
  }
  return plan;
}

/** Whether a new or moved visit leaves room for its own travel and for the next visit's; clashes elsewhere in the day do not count. */
export function fitsTravel(visit: DayVisit, others: DayVisit[], barberId: string, settings: TravelSettings) {
  const day = [...others.filter(other => other.id !== visit.id), visit];
  const plan = planDay(day, barberId, settings);
  const own = plan.get(visit.id)!;
  const next = day.filter(other => other.id !== visit.id && other.startTime >= visit.startTime).sort((x, y) => x.startTime.localeCompare(y.startTime))[0];
  return { fits: !own.clash && !(next && plan.get(next.id)!.clash), minutes: own.minutes };
}
