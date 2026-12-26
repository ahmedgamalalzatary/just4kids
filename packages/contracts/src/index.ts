import { z } from "zod";
export * from "./auth.js";
export * from "./organization.js";
export * from "./availability.js";
export * from "./clients.js";
export * from "./areas.js";
export * from "./bookings.js";
export * from "./cash.js";
export * from "./reports.js";
export * from "./salon.js";
export * from "./collections.js";
export * from "./locations.js";
export * from "./settings.js";
export * from "./travel.js";
export * from "./holidays.js";
export * from "./web-booking.js";

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("api"),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
