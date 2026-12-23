import { z } from "zod";

// Whole minutes. WhatsApp still offers whole hours, so it rounds a visit's minutes up.
const wholeMinutes = (min: number, max: number) => z.number().int().min(min).max(max);
// Empty (null) means every client cancellation on WhatsApp happens at once.
export const lateCancellationHoursSchema = z.number().int().min(1).max(168).nullable();
// One row per number of children (0 is adults only): the visit length in minutes, and whether such a WhatsApp request is approved without staff.
// extraMinutes: what an extra service adds for that many children; empty (null) uses extraServiceMinutes.
export const visitLengthSchema = z.strictObject({ children: z.number().int().min(0).max(20), minutes: wholeMinutes(1, 480), autoApprove: z.boolean(), extraMinutes: wholeMinutes(0, 240).nullable().default(null) });
const visitLengthsSchema = z.array(visitLengthSchema).max(21).refine(rows => new Set(rows.map(row => row.children)).size === rows.length);
const settingsShape = {
  lateCancellationHours: lateCancellationHoursSchema,
  // The length for a number of children with no row, and what an extra service adds (0: nothing).
  defaultVisitMinutes: wholeMinutes(1, 480),
  extraServiceMinutes: wholeMinutes(0, 240),
  // The barber of every WhatsApp visit with an extra service (null: any barber).
  extraServiceBarberId: z.uuid().nullable(),
  visitLengths: visitLengthsSchema,
};
// Only the settings sent change; visitLengths replaces the whole table.
export const settingsUpdateSchema = z.strictObject(settingsShape).partial().refine(value => Object.keys(value).length > 0);
export const settingsResponseSchema = z.object(settingsShape);

export type VisitLength = z.infer<typeof visitLengthSchema>;
export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;
export type SettingsResponse = z.infer<typeof settingsResponseSchema>;
