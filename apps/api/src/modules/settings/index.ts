import { Router } from "express";
import { ZodError } from "zod";
import { settingsResponseSchema, settingsUpdateSchema } from "@just4kids/contracts";
import type { SettingsUpdate } from "@just4kids/contracts";
import type { createDatabase } from "@just4kids/db";
import { appSettings } from "@just4kids/db/schema";
import { eq } from "drizzle-orm";
import type { AuthModule } from "../auth/index.js";
import { HttpError } from "../../lib/http-error.js";

const MAIN = "main";

/** Reads and saves the one row of system settings; no row means every setting is empty. */
export function createSettingsRepository(connection: ReturnType<typeof createDatabase>) {
  const { db } = connection;
  return {
    async get() {
      const [row] = await db.select().from(appSettings).where(eq(appSettings.id, MAIN));
      return { lateCancellationHours: row?.lateCancellationHours ?? null };
    },
    async save(input: SettingsUpdate) {
      const updatedAt = new Date();
      await db.insert(appSettings).values({ id: MAIN, ...input, updatedAt }).onDuplicateKeyUpdate({ set: { ...input, updatedAt } });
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
