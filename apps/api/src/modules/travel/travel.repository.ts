import type { Database } from "@just4kids/db";
import { areaGovernorates, areas, areaTravel, barberBases, branchGovernorates, governorateTravel } from "@just4kids/db/schema";
import type { Transaction } from "../availability/availability.repository.js";
import { pairKey } from "./travel.service.js";
import type { Place, TravelSettings } from "./travel.service.js";

/** All travel settings at once; the tables are small. */
export async function readTravelSettings(executor: Database | Transaction): Promise<TravelSettings> {
  const [areaRows, areaGovernorateRows, branchGovernorateRows, governorateRows, areaTimeRows, baseRows] = await Promise.all([
    executor.select({ id: areas.id, name: areas.name }).from(areas),
    executor.select().from(areaGovernorates),
    executor.select().from(branchGovernorates),
    executor.select().from(governorateTravel),
    executor.select().from(areaTravel),
    executor.select().from(barberBases),
  ]);
  return {
    areaIds: new Map(areaRows.map(row => [row.name.trim().toLowerCase(), row.id])),
    areaGovernorates: new Map(areaGovernorateRows.map(row => [row.areaId, row.governorateId])),
    branchGovernorates: new Map(branchGovernorateRows.map(row => [row.branchId, row.governorateId])),
    governorateTimes: new Map(governorateRows.map(row => [pairKey(row.governorateA, row.governorateB), row.minutes])),
    areaTimes: new Map(areaTimeRows.map(row => [pairKey(row.areaA, row.areaB), row.minutes])),
    bases: new Map(baseRows.flatMap(row => {
      const place: Place | null = row.areaId ? { kind: "area", id: row.areaId } : row.branchId ? { kind: "branch", id: row.branchId } : null;
      return place ? [[row.employeeId, place] as const] : [];
    })),
  };
}
