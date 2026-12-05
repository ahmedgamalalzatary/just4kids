import { randomUUID } from "node:crypto";
import { Router } from "express";
import { ZodError } from "zod";
import { asc, eq, inArray } from "drizzle-orm";
import { governorateCreateSchema, governorateResponseSchema, governorateUpdateSchema, travelResponseSchema, travelUpdateSchema } from "@just4kids/contracts";
import type { TravelUpdate } from "@just4kids/contracts";
import type { createDatabase } from "@just4kids/db";
import { areaGovernorates, areas, areaTravel, barberBases, branches, branchGovernorates, employees, governorates, governorateTravel } from "@just4kids/db/schema";
import type { AuthModule } from "../auth/index.js";
import { deny } from "../../lib/security.js";
import { HttpError } from "../../lib/http-error.js";

const databaseCode = (error: unknown) => {
  const underlying = typeof error === "object" && error !== null && "cause" in error ? error.cause : error;
  return typeof underlying === "object" && underlying !== null && "code" in underlying ? underlying.code : undefined;
};
function requestError(error: unknown) {
  if (error instanceof ZodError) return new HttpError(400, "INVALID_INPUT", "Invalid travel settings");
  const code = databaseCode(error);
  if (code === "ER_DUP_ENTRY") return new HttpError(409, "GOVERNORATE_NAME_EXISTS", "A governorate with this name already exists");
  // A governorate, area, branch or barber that does not exist.
  if (code === "ER_NO_REFERENCED_ROW_2" || code === "ER_NO_REFERENCED_ROW") return new HttpError(400, "INVALID_INPUT", "Invalid travel settings");
  return error;
}
/** An area, branch or barber that does not exist. */
const unknown = () => new HttpError(400, "INVALID_INPUT", "Invalid travel settings");
/** A pair stored once, smaller id first. */
const ordered = (a: string, b: string) => (a <= b ? [a, b] : [b, a]) as [string, string];

/** Reads and saves the travel settings: governorates, the travel between them and between areas, and where areas, branches and barbers are. */
export function createTravelRepository(connection: ReturnType<typeof createDatabase>) {
  const { db } = connection;
  return {
    async get() {
      const [governorateRows, governorateTimes, areaTimes, areaRows, branchRows, barberRows] = await Promise.all([
        db.select({ id: governorates.id, name: governorates.name }).from(governorates).orderBy(asc(governorates.name)),
        db.select().from(governorateTravel).orderBy(asc(governorateTravel.governorateA), asc(governorateTravel.governorateB)),
        db.select().from(areaTravel).orderBy(asc(areaTravel.areaA), asc(areaTravel.areaB)),
        db.select({ id: areas.id, name: areas.name, enabled: areas.enabled, governorateId: areaGovernorates.governorateId }).from(areas).leftJoin(areaGovernorates, eq(areaGovernorates.areaId, areas.id)).orderBy(asc(areas.name), asc(areas.id)),
        db.select({ id: branches.id, name: branches.name, governorateId: branchGovernorates.governorateId }).from(branches).leftJoin(branchGovernorates, eq(branchGovernorates.branchId, branches.id)).orderBy(asc(branches.name), asc(branches.id)),
        db.select({ id: employees.accountId, name: employees.displayName, areaId: barberBases.areaId, branchId: barberBases.branchId }).from(employees).leftJoin(barberBases, eq(barberBases.employeeId, employees.accountId)).orderBy(asc(employees.displayName), asc(employees.accountId)),
      ]);
      return {
        governorates: governorateRows,
        governorateTimes: governorateTimes.map(row => ({ a: row.governorateA, b: row.governorateB, minutes: row.minutes })),
        areaTimes: areaTimes.map(row => ({ a: row.areaA, b: row.areaB, minutes: row.minutes })),
        areas: areaRows, branches: branchRows,
        barbers: barberRows.map(row => ({ ...row, areaId: row.areaId ?? null, branchId: row.branchId ?? null })),
      };
    },
    /** Saves the parts sent in one transaction. */
    async save(input: TravelUpdate) {
      await db.transaction(async transaction => {
        if (input.governorateTimes) {
          await transaction.delete(governorateTravel);
          if (input.governorateTimes.length) await transaction.insert(governorateTravel).values(input.governorateTimes.map(row => { const [governorateA, governorateB] = ordered(row.a, row.b); return { governorateA, governorateB, minutes: row.minutes }; }));
        }
        if (input.areaTimes) {
          await transaction.delete(areaTravel);
          if (input.areaTimes.length) await transaction.insert(areaTravel).values(input.areaTimes.map(row => { const [areaA, areaB] = ordered(row.a, row.b); return { areaA, areaB, minutes: row.minutes }; }));
        }
        for (const row of input.areaGovernorates ?? []) {
          if (!(await transaction.select({ id: areas.id }).from(areas).where(eq(areas.id, row.areaId))).length) throw unknown();
          await transaction.delete(areaGovernorates).where(eq(areaGovernorates.areaId, row.areaId));
          if (row.governorateId) await transaction.insert(areaGovernorates).values({ areaId: row.areaId, governorateId: row.governorateId });
        }
        for (const row of input.branchGovernorates ?? []) {
          if (!(await transaction.select({ id: branches.id }).from(branches).where(eq(branches.id, row.branchId))).length) throw unknown();
          await transaction.delete(branchGovernorates).where(eq(branchGovernorates.branchId, row.branchId));
          if (row.governorateId) await transaction.insert(branchGovernorates).values({ branchId: row.branchId, governorateId: row.governorateId });
        }
        for (const row of input.barberBases ?? []) {
          if (!(await transaction.select({ id: employees.accountId }).from(employees).where(eq(employees.accountId, row.barberId))).length) throw unknown();
          await transaction.delete(barberBases).where(eq(barberBases.employeeId, row.barberId));
          if (row.areaId || row.branchId) await transaction.insert(barberBases).values({ employeeId: row.barberId, areaId: row.areaId, branchId: row.branchId });
        }
      });
      return this.get();
    },
    async createGovernorate(name: string) {
      const id = randomUUID(), now = new Date();
      await db.insert(governorates).values({ id, name, createdAt: now, updatedAt: now });
      return { id, name };
    },
    async renameGovernorate(id: string, name: string) {
      const [found] = await db.select({ id: governorates.id }).from(governorates).where(eq(governorates.id, id));
      if (!found) return undefined;
      await db.update(governorates).set({ name, updatedAt: new Date() }).where(eq(governorates.id, id));
      return { id, name };
    },
    /** Removes the governorate with its travel times; its areas and branches are left with no governorate. */
    async deleteGovernorate(id: string) {
      const [found] = await db.select({ id: governorates.id }).from(governorates).where(inArray(governorates.id, [id]));
      if (!found) return false;
      await db.delete(governorates).where(eq(governorates.id, id));
      return true;
    },
  };
}

export function createTravel(connection: ReturnType<typeof createDatabase>, auth: AuthModule) {
  const repository = createTravelRepository(connection);
  const router = Router();
  router.use((_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });
  router.use(auth.requireAuth, auth.requireAdmin);
  router.get("/", async (_request, response, next) => {
    try { response.json(travelResponseSchema.parse(await repository.get())); } catch (error) { next(error); }
  });
  router.put("/", auth.requireCsrf, async (request, response, next) => {
    try { response.json(travelResponseSchema.parse(await repository.save(travelUpdateSchema.parse(request.body)))); } catch (error) { next(requestError(error)); }
  });
  router.post("/governorates", auth.requireCsrf, async (request, response, next) => {
    try { response.status(201).json(governorateResponseSchema.parse(await repository.createGovernorate(governorateCreateSchema.parse(request.body).name))); } catch (error) { next(requestError(error)); }
  });
  router.patch("/governorates/:id", auth.requireCsrf, async (request, response, next) => {
    try {
      const renamed = await repository.renameGovernorate(String(request.params.id), governorateUpdateSchema.parse(request.body).name);
      if (!renamed) { deny(response, 404, "NOT_FOUND", "Governorate not found"); return; }
      response.json(governorateResponseSchema.parse(renamed));
    } catch (error) { next(requestError(error)); }
  });
  router.delete("/governorates/:id", auth.requireCsrf, async (request, response, next) => {
    try {
      if (!await repository.deleteGovernorate(String(request.params.id))) { deny(response, 404, "NOT_FOUND", "Governorate not found"); return; }
      response.status(204).end();
    } catch (error) { next(requestError(error)); }
  });
  return router;
}
