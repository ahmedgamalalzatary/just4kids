import { healthResponseSchema } from "@just4kids/contracts";
import express from "express";
import type { ErrorRequestHandler } from "express";
import helmet from "helmet";
import type { AuthModule } from "./modules/auth/index.js";
import { HttpError } from "./lib/http-error.js";
import type { createDatabase } from "@just4kids/db";
import type { ApiEnv } from "./configs/env.js";
import { createBranches } from "./modules/branches/index.js";
import { createEmployees } from "./modules/employees/index.js";
import { createSchedules } from "./modules/schedules/index.js";
import { createClients } from "./modules/clients/index.js";
import { createAreas } from "./modules/areas/index.js";
import { createBookings } from "./modules/bookings/index.js";
import { createSalon } from "./modules/salon/index.js";
import { createCollections } from "./modules/collections/index.js";
import { createReports } from "./modules/reports/index.js";
import { createLocations } from "./modules/locations/index.js";
import { createSettings } from "./modules/settings/index.js";
import { createTravel } from "./modules/travel/index.js";
import { createHolidays } from "./modules/holidays/index.js";
import { createWebBooking } from "./modules/web-booking/index.js";
import type { WhatsAppModule } from "./modules/whatsapp/index.js";

export function createApp(options?: { auth: AuthModule; connection?: ReturnType<typeof createDatabase>; env?: ApiEnv; whatsapp?: WhatsAppModule }) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  // OpenWA posts without a browser origin or session and signs the raw body, so its webhook comes before the JSON parser and origin guard.
  if (options?.whatsapp) app.use("/whatsapp", (_request, response, next) => { response.set("Cache-Control", "no-store"); next(); }, options.whatsapp.router);
  app.use(express.json());

  if (options?.auth) {
    app.use("/auth", (_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });
    app.use(options.auth.guardOrigin);
    app.use("/auth", options.auth.router);
    if (options.connection) app.use("/branches", createBranches(options.connection, options.auth));
    if (options.connection && options.env) app.use("/employees", createEmployees(options.connection, options.auth, options.env));
    if (options.connection) app.use("/clients", createClients(options.connection, options.auth));
    if (options.connection) app.use("/areas", createAreas(options.connection, options.auth));
    if (options.connection) app.use("/bookings", createBookings(options.connection, options.auth, options.whatsapp?.visitCompleted));
    if (options.connection) app.use("/salon", createSalon(options.connection, options.auth));
    if (options.connection) app.use("/collections", createCollections(options.connection, options.auth));
    if (options.connection) app.use("/reports", createReports(options.connection, options.auth));
    if (options.connection) app.use("/locations", createLocations(options.connection, options.auth));
    if (options.connection) app.use("/settings", createSettings(options.connection, options.auth));
    if (options.connection) app.use("/travel", createTravel(options.connection, options.auth));
    if (options.connection) app.use("/holidays", createHolidays(options.connection, options.auth));
    if (options.connection) {
      const schedules = createSchedules(options.connection, options.auth);
      app.use("/schedules", schedules.router);
      app.use("/availability", schedules.eligibleRouter);
    }
    if (options.whatsapp?.web.enabled) {
      app.use("/web-booking", createWebBooking(options.whatsapp.web));
    }
  }

  app.get("/health", (_request, response) => {
    response.json(healthResponseSchema.parse({ status: "ok", service: "api" }));
  });

  app.use((_request, response) => {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
  });

  app.use(errorHandler);
  return app;
}

export const errorHandler: ErrorRequestHandler = (error: unknown, request, response, _next) => {
  if (error instanceof HttpError) { response.status(error.status).json({ error: { code: error.code, message: error.message } }); return; }
  const errorStatus = typeof error === "object" && error !== null && "status" in error ? error.status : undefined;
  const status = typeof errorStatus === "number" && errorStatus >= 400 && errorStatus < 500 ? errorStatus : 500;
  // Unexpected failures stay generic for the caller but must reach the server log.
  if (status === 500) console.error(`Unexpected error on ${request.method} ${request.originalUrl}`, error);
  const code = status === 400 ? "INVALID_JSON" : status === 413 ? "REQUEST_TOO_LARGE" : "INTERNAL_ERROR";
  response.status(status).json({ error: { code, message: "Could not process the request" } });
};
