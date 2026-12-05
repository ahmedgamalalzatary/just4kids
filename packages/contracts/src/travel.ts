import { z } from "zod";

// Travel minutes in half-hour steps; a pair with no row counts as 0.
const minutes = z.number().int().min(0).max(480).refine(value => value % 30 === 0);
const id = z.uuid();
const name = z.string().trim().min(1).max(120);
/** No two entries for the same pair, in either order; an area pair must be two different areas. */
const pairsSchema = (distinct: boolean) => z.array(z.strictObject({ a: id, b: id, minutes })).max(2000)
  .refine(rows => rows.every(row => !distinct || row.a !== row.b))
  .refine(rows => new Set(rows.map(row => [row.a, row.b].sort().join("|"))).size === rows.length);

export const governorateCreateSchema = z.strictObject({ name });
export const governorateUpdateSchema = z.strictObject({ name });
export const governorateResponseSchema = z.strictObject({ id, name });

// Only the parts sent change. governorateTimes and areaTimes replace their whole tables; the rest change only the rows sent.
export const travelUpdateSchema = z.strictObject({
  governorateTimes: pairsSchema(false),
  areaTimes: pairsSchema(true),
  areaGovernorates: z.array(z.strictObject({ areaId: id, governorateId: id.nullable() })).max(2000),
  branchGovernorates: z.array(z.strictObject({ branchId: id, governorateId: id.nullable() })).max(200),
  // A barber's base is an area or a branch, never both; both null removes it.
  barberBases: z.array(z.strictObject({ barberId: id, areaId: id.nullable(), branchId: id.nullable() }).refine(row => !(row.areaId && row.branchId))).max(500),
}).partial().refine(value => Object.keys(value).length > 0);

export const travelResponseSchema = z.object({
  governorates: z.array(governorateResponseSchema),
  // Pairs are returned with a <= b.
  governorateTimes: z.array(z.object({ a: id, b: id, minutes })),
  areaTimes: z.array(z.object({ a: id, b: id, minutes })),
  areas: z.array(z.object({ id, name: z.string(), enabled: z.boolean(), governorateId: id.nullable() })),
  branches: z.array(z.object({ id, name: z.string(), governorateId: id.nullable() })),
  barbers: z.array(z.object({ id, name: z.string(), areaId: id.nullable(), branchId: id.nullable() })),
});

const time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
// A planned visit to check against the barber's day; bookingId is the reservation being moved, left out of the day.
export const travelCheckQuerySchema = z.strictObject({ employeeId: id, date: z.iso.date(), startTime: time, endTime: time, area: name, bookingId: id.optional() });
export const travelCheckResponseSchema = z.object({ fits: z.boolean(), minutes: z.number().int() });

export type GovernorateCreate = z.infer<typeof governorateCreateSchema>;
export type TravelUpdate = z.infer<typeof travelUpdateSchema>;
export type TravelResponse = z.infer<typeof travelResponseSchema>;
