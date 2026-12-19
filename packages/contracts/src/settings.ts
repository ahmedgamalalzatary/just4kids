import { z } from "zod";

const halfHours = (min: number, max: number) => z.number().int().min(min).max(max).refine(value => value % 30 === 0);
// Empty (null) means every client cancellation on WhatsApp happens at once.
export const lateCancellationHoursSchema = z.number().int().min(1).max(168).nullable();
// One row per number of children (0 is adults only): the visit length in half hours, and whether such a WhatsApp request is approved without staff.
export const visitLengthSchema = z.strictObject({ children: z.number().int().min(0).max(20), minutes: halfHours(30, 480), autoApprove: z.boolean() });
const visitLengthsSchema = z.array(visitLengthSchema).max(21).refine(rows => new Set(rows.map(row => row.children)).size === rows.length);
const settingsShape = {
  lateCancellationHours: lateCancellationHoursSchema,
  // The length for a number of children with no row, and what an extra service adds (0: nothing).
  defaultVisitMinutes: halfHours(30, 480),
  extraServiceMinutes: halfHours(0, 240),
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
