import { z } from "zod";

// Empty (null) means every client cancellation on WhatsApp happens at once.
export const lateCancellationHoursSchema = z.number().int().min(1).max(168).nullable();
export const settingsUpdateSchema = z.strictObject({ lateCancellationHours: lateCancellationHoursSchema });
export const settingsResponseSchema = z.object({ lateCancellationHours: lateCancellationHoursSchema });

export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;
export type SettingsResponse = z.infer<typeof settingsResponseSchema>;
