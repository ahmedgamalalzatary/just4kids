import { z } from "zod";

// The booking website: the WhatsApp bot's own steps and rules, opened from the personal link in the bot's first message.
// Each input stands in for one chat message at the client's current step; the bot's code checks it exactly as it checks the chat.
const part = z.string().trim().max(200).nullish();
export const webBookingInputSchema = z.union([
  // A list option, by its number in the chat's list.
  z.strictObject({ choice: z.number().int().min(1).max(100) }),
  // A number of adults or children; the bot answers numbers outside 1-50 with its own message.
  z.strictObject({ count: z.number().int().min(0).max(1000) }),
  // An area, by its name.
  z.strictObject({ area: z.string().trim().min(1).max(200) }),
  // The written home address, or the hospital's wing, floor and room, with an optional Google Maps link and an optional 2nd mobile
  // number (the bot checks it is 7 to 15 digits).
  z.strictObject({
    address: z.strictObject({ block: part, street: part, houseNumber: part, buildingName: part, avenue: part, floor: part, apartment: part, gate: part, blueNumber: part, wing: part, room: part }),
    mapsUrl: z.string().trim().max(500).nullable(),
    secondPhone: z.string().trim().max(40).nullish(),
  }),
  // Back to the main menu, as the word "menu" does in the chat.
  z.strictObject({ menu: z.literal(true) }),
]);

// One option of a screen: its number in the chat's list and its words; value is the date (YYYY-MM-DD) or start time (HH:MM) it
// stands for, barber the barber it books (name in the chat's language; photo: they have a photo), back the option that goes back.
export const webBookingOptionSchema = z.object({
  choice: z.number(), label: z.string(), value: z.string().optional(), barber: z.object({ id: z.string(), name: z.string(), photo: z.boolean() }).optional(), back: z.boolean().optional(),
});
// One screen: the bot's reply without its numbered list, and the list as options. areas: the area names at the area step;
// address: the form the address step asks for; secondPhone: that form also has the optional 2nd mobile number (a booking, not an
// address change). finished: a request was sent or the chat ended, so nothing is left to choose.
export const webBookingViewSchema = z.object({
  step: z.string(), language: z.enum(["en", "ar"]).nullable(), message: z.string(), options: z.array(webBookingOptionSchema), finished: z.boolean(),
  areas: z.array(z.string()).optional(), address: z.enum(["home", "hospital"]).optional(), secondPhone: z.literal(true).optional(),
});

export type WebBookingInput = z.input<typeof webBookingInputSchema>;
export type WebBookingOption = z.infer<typeof webBookingOptionSchema>;
export type WebBookingView = z.infer<typeof webBookingViewSchema>;
