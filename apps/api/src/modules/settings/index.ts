import { Router } from "express";
import { ZodError } from "zod";
import { settingsResponseSchema, settingsUpdateSchema } from "@just4kids/contracts";
import type { SettingsUpdate } from "@just4kids/contracts";
import type { createDatabase } from "@just4kids/db";
import { appSettings, employees, visitLengths } from "@just4kids/db/schema";
import { asc, eq } from "drizzle-orm";
import type { AuthModule } from "../auth/index.js";
import { HttpError } from "../../lib/http-error.js";

const MAIN = "main";

/** Reads and saves the system settings: one row (none means every default) and the visit length table. */
export function createSettingsRepository(connection: ReturnType<typeof createDatabase>) {
  const { db } = connection;
  return {
    async get() {
      const [[row], lengths] = await Promise.all([
        db.select().from(appSettings).where(eq(appSettings.id, MAIN)),
        db.select().from(visitLengths).orderBy(asc(visitLengths.children)),
      ]);
      return { lateCancellationHours: row?.lateCancellationHours ?? null, defaultVisitMinutes: row?.defaultVisitMinutes ?? 60, extraServiceMinutes: row?.extraServiceMinutes ?? 60, extraServiceBarberId: row?.extraServiceBarberId ?? null, visitLengths: lengths };
    },
    async save({ visitLengths: rows, ...input }: SettingsUpdate) {
      if (input.extraServiceBarberId) {
        const [barber] = await db.select({ id: employees.accountId }).from(employees).where(eq(employees.accountId, input.extraServiceBarberId));
        if (!barber) throw new HttpError(400, "INVALID_INPUT", "Invalid settings");
      }
      const updatedAt = new Date();
      await db.transaction(async transaction => {
        await transaction.insert(appSettings).values({ id: MAIN, ...input, updatedAt }).onDuplicateKeyUpdate({ set: { ...input, updatedAt } });
        if (!rows) return;
        await transaction.delete(visitLengths);
        if (rows.length) await transaction.insert(visitLengths).values(rows);
      });
      return this.get();
    },
  };
}
export type SettingsRepository = ReturnType<typeof createSettingsRepository>;

export function createSettings(connection: ReturnType<typeof createDatabase>, auth: AuthModule) {
  const repository = createSettingsRepository(connection);
  const router = Router();
  router.use((_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });
  router.use(auth.requireAuth, auth.requireAdmin);
  router.get("/", async (_request, response, next) => {
    try { response.json(settingsResponseSchema.parse(await repository.get())); } catch (error) { next(error); }
  });
  router.put("/", auth.requireCsrf, async (request, response, next) => {
    try { response.json(settingsResponseSchema.parse(await repository.save(settingsUpdateSchema.parse(request.body)))); }
    catch (error) { next(error instanceof ZodError ? new HttpError(400, "INVALID_INPUT", "Invalid settings") : error); }
  });
  return router;
}
