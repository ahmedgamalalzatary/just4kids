import { z } from "zod";

// A day the whole salon is closed. WhatsApp clients who pick it get the message in their language (Arabic when no English is set),
// and staff booking it in the dashboard see it as a warning.
const message = z.string().trim().max(1000);
export const holidayCreateSchema = z.strictObject({
  date: z.iso.date(),
  messageAr: message.min(1),
  // Empty means the Arabic message is sent to English chats too.
  messageEn: message.nullable().optional().transform(value => value || null),
});
export const holidaySchema = z.object({ date: z.iso.date(), messageAr: z.string(), messageEn: z.string().nullable() });
// Today's and later holidays, in date order.
export const holidaysResponseSchema = z.object({ holidays: z.array(holidaySchema) });

export type HolidayCreate = z.input<typeof holidayCreateSchema>;
export type Holiday = z.infer<typeof holidaySchema>;
export type HolidaysResponse = z.infer<typeof holidaysResponseSchema>;
