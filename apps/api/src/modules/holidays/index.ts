import { Router } from "express";
import { ZodError } from "zod";
import { asc, eq, gte } from "drizzle-orm";
import { holidayCreateSchema, holidaySchema, holidaysResponseSchema } from "@just4kids/contracts";
import type { Holiday } from "@just4kids/contracts";
import type { createDatabase } from "@just4kids/db";
import { holidays } from "@just4kids/db/schema";
import type { AuthModule } from "../auth/index.js";
import { HttpError } from "../../lib/http-error.js";

/** Today's date in Kuwait. */
const kuwaitToday = (now: Date) => new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
const columns = { date: holidays.date, messageAr: holidays.messageAr, messageEn: holidays.messageEn };
const isDuplicate = (error: unknown) => {
  const underlying = typeof error === "object" && error !== null && "cause" in error ? error.cause : error;
  return typeof underlying === "object" && underlying !== null && "code" in underlying && underlying.code === "ER_DUP_ENTRY";
};

/** Days the whole salon is closed, each with the message WhatsApp clients get when they pick it. */
export function createHolidaysRepository(connection: ReturnType<typeof createDatabase>) {
  const { db } = connection;
  return {
    /** Today's and later holidays in date order. */
    upcoming: (now: Date) => db.select(columns).from(holidays).where(gte(holidays.date, kuwaitToday(now))).orderBy(asc(holidays.date)),
    async add(input: Holiday, now: Date) {
      if (input.date < kuwaitToday(now)) throw new HttpError(400, "HOLIDAY_IN_PAST", "A holiday must be today or later");
      try { await db.insert(holidays).values({ ...input, createdAt: now }); }
      catch (error) { throw isDuplicate(error) ? new HttpError(409, "HOLIDAY_EXISTS", "This day is already a holiday") : error; }
      return input;
    },
    async remove(date: string) {
      const [result] = await db.delete(holidays).where(eq(holidays.date, date));
      return result.affectedRows > 0;
    },
  };
}
export type HolidaysRepository = ReturnType<typeof createHolidaysRepository>;

export function createHolidays(connection: ReturnType<typeof createDatabase>, auth: AuthModule) {
  const repository = createHolidaysRepository(connection);
  const router = Router();
  router.use((_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });
  // Every signed-in user reads them (the reservation form warns about them); only administrators change them.
  router.use(auth.requireAuth);
  router.get("/", async (_request, response, next) => {
    try { response.json(holidaysResponseSchema.parse({ holidays: await repository.upcoming(new Date()) })); } catch (error) { next(error); }
  });
  router.post("/", auth.requireAdmin, auth.requireCsrf, async (request, response, next) => {
    try { response.status(201).json(holidaySchema.parse(await repository.add(holidayCreateSchema.parse(request.body), new Date()))); }
    catch (error) { next(error instanceof ZodError ? new HttpError(400, "INVALID_INPUT", "Invalid holiday") : error); }
  });
  router.delete("/:date", auth.requireAdmin, auth.requireCsrf, async (request, response, next) => {
    try {
      if (!(await repository.remove(String(request.params.date)))) throw new HttpError(404, "HOLIDAY_NOT_FOUND", "No holiday on this day");
      response.status(204).end();
    } catch (error) { next(error); }
  });
  return router;
}
