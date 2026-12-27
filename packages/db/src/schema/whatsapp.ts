import { bigint, boolean, datetime, foreignKey, index, int, json, mysqlEnum, mysqlTable, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { bookings } from "./bookings.js";

// WhatsApp conversations are kept indefinitely; an approved request becomes a normal reservation.
// price_list is the home list; the salon list has its own photo.
// barber_photo is the chosen barber's dashboard photo, named by the message's mediaBarberId.
export type WhatsAppMedia = "price_list" | "salon_price_list" | "barber_photo";
export type WhatsAppAddress = { block: string; street: string; houseNumber: string | null; buildingName: string | null; avenue: string | null; floor: string | null; apartment: string | null; mapsUrl: string | null; gate?: string | null; blueNumber?: string | null };
export type WhatsAppWho = "boy" | "girl" | "baby" | "special" | "both" | "medical" | "adults" | "family";
export type WhatsAppVisitType = "home" | "hospital";
export type WhatsAppHospital = { wing: string; floor: string; room: string };
// hair_wash is no longer offered; older requests keep it.
export type WhatsAppExtra = "manicure_pedicure" | "manicure" | "pedicure" | "hair_wash" | "hair_wash_treatment" | "blow_dry_styling" | "wavy_hair";
export type WhatsAppRequestDetails = {
  // Set only on a cancellation's details; a reservation request has none.
  type?: undefined;
  // The language of this request, for the client's approval or rejection; the chat's language restarts after each request. Older requests have none.
  language?: "en" | "ar" | null;
  // Null when the flow has no answer; requests saved before this field have none either.
  who?: WhatsAppWho | null;
  adults: number; children: number; specialChildren: number;
  // Null only on older requests where the client chose "any barber": staff name one when approving.
  barberId: string | null; barberName: string | null;
  date: string; startTime: string; endTime: string; areaId: string; area: string; address: WhatsAppAddress;
  // Older requests have none; null means the client chose no extra service.
  extra?: WhatsAppExtra | null;
  // Older requests have none, and are home visits.
  visitType?: WhatsAppVisitType | null;
  hospital?: WhatsAppHospital | null;
  // An extra service adds an hour; true when the barber was not free in that hour, so staff arrange the visit by hand.
  extraHourBusy?: boolean;
  // Another mobile number to reach the client, from the booking website's optional field; the reservation keeps it as a note.
  secondPhone?: string;
};
// An upcoming visit of the client: a reservation in the dashboard, or a WhatsApp request staff have not decided yet.
export type WhatsAppReservation = { date: string; startTime: string; endTime: string; barber: { name: string; nameAr?: string | null } | null }
  & ({ kind: "booking"; id: string; reference: string } | { kind: "request"; number: number });
// A client's cancellation of a reservation, waiting for staff to approve or refuse it.
export type WhatsAppCancelDetails = { type: "cancel"; reservation: WhatsAppReservation; language: "en" | "ar" | null };
// A client's new address for one upcoming reservation, waiting for staff to approve or refuse it.
export type WhatsAppAddressDetails = { type: "address"; reservation: WhatsAppReservation; areaId: string; area: string; address: WhatsAppAddress; language: "en" | "ar" | null };
export type WhatsAppStaffAction =
  | ({ type: "new_request"; requestNumber: number } & Omit<WhatsAppRequestDetails, "type">)
  | { type: "cancel"; requestNumber: number; reservation: WhatsAppReservation }
  | { type: "change"; text: string; reservation?: WhatsAppReservation }
  | { type: "talk" }
  | { type: "forward"; summary: string }
  // barber: whether the barber was messaged now, already earlier that day, or has no number.
  | { type: "barber_eta"; reference: string; barber: "told" | "told_earlier" | "no_phone" }
  | { type: "address_change"; requestNumber: number; reservation: WhatsAppReservation; area: string; address: WhatsAppAddress }
  | { type: "no_barber"; tried: string[]; details: WhatsAppRequestDetails };
// Where one client is in the numbered menus.
// savedAddress asks whether the barber comes to the address of the client's last reservation.
// noUpcoming offers a booking when the client checks a reservation and has none; reminder is the reservation-day message (confirm or cancel).
// verify shows one reservation (option 5) to confirm, change its address (addressConfirm sends the new one to staff), or cancel.
// reservation is no longer used; older saved chats may still be on it and go back to the menu.
// suggest offers the barber the code chose once the address is known (barber lists the others who can come).
// barberTimes lists barbers with their other start times that day, when no barber can come at the time chosen.
export type WhatsAppFlowStep = "language" | "menu" | "who" | "adults" | "children" | "barber" | "date" | "time" | "extra" | "visitType" | "savedAddress" | "area" | "address" | "confirm" | "change" | "branch" | "reservations" | "reservation" | "cancelConfirm" | "noUpcoming" | "reminder" | "verify" | "addressConfirm" | "suggest" | "barberTimes" | "extraFull";
export type WhatsAppFlow = {
  step: WhatsAppFlowStep; language: "en" | "ar" | null;
  // The step to return to after the client changes language in the middle of a booking, or backs out of changing the day or time.
  resume?: WhatsAppFlowStep;
  who?: WhatsAppWho; adults?: number; children?: number;
  // name is the English name; nameAr is shown to Arabic chats when set.
  barber?: { id: string; name: string; nameAr?: string | null } | null;
  date?: string; startTime?: string; endTime?: string; extra?: WhatsAppExtra | null; extraHourBusy?: boolean;
  // Older flows have none, and are home visits.
  visitType?: WhatsAppVisitType;
  // The hospital location, used as the reservation note; home-address fields stay unused.
  hospital?: WhatsAppHospital;
  // What the numbers of the last sent date, barber (ids, or id@HH:MM for another start) or time list stand for, so a list that changed since keeps its meaning.
  offered?: string[];
  area?: { id: string; name: string }; address?: WhatsAppAddress;
  // The barber the client asked for by name in this booking, put first from then on.
  wantedBarberId?: string;
  // True when the client chose the saved address, so the confirmation's back option returns to that question.
  savedAddressUsed?: boolean;
  // Keep supplied details while asking for missing required fields. A Maps link alone is kept but not enough.
  draft?: { written?: Partial<Omit<WhatsAppAddress, "mapsUrl">>; mapsUrl?: string };
  // The upcoming reservation the client chose to change, or the one today's reminder is about.
  reservation?: WhatsAppReservation;
  // True while the client writes a new address for the reservation (option 5, change address) instead of booking.
  addressChange?: boolean;
  // "verify" when the reservations list was opened from option 5; otherwise the list is for a cancellation (option 4).
  pick?: "verify";
  // True once the unfinished-booking message was sent for this booking, so it is sent once.
  nudged?: boolean;
  // How many times no barber could come at the date and time chosen ("date HH:MM" each), kept across restarts of the booking
  // until the chat goes idle; staff are told once, on the second.
  noBarberTries?: number; noBarberTried?: string[];
  // The optional 2nd mobile number written on the website's address form (digits, with an optional +).
  secondPhone?: string;
};

export const whatsappConversations = mysqlTable("whatsapp_conversations", {
  id: varchar("id", { length: 36 }).primaryKey(),
  phone: varchar("phone", { length: 16 }).notNull(),
  // Replies go to the sender's own chat, which may be a privacy id (@lid) rather than the phone.
  chatId: varchar("chat_id", { length: 255 }).notNull(),
  // A worker owns the conversation until leaseUntil; retryAt delays the next attempt after a failure.
  leaseUntil: datetime("lease_until", { mode: "date", fsp: 3 }),
  retryAt: datetime("retry_at", { mode: "date", fsp: 3 }),
  failures: int("failures").notNull().default(0),
  flow: json("flow").$type<WhatsAppFlow>(),
  // Staff took over from the business phone; the AI stays silent until staff send "ai on".
  aiPaused: boolean("ai_paused").notNull().default(false),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
  updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }).notNull(),
}, table => [uniqueIndex("whatsapp_conversations_phone_unique").on(table.phone)]);

export const whatsappRequests = mysqlTable("whatsapp_requests", {
  // The number staff see in summaries and updates ("WhatsApp request #12").
  number: int("number").autoincrement().primaryKey(),
  conversationId: varchar("conversation_id", { length: 36 }).notNull(),
  // A reservation request, or a cancellation (type "cancel") of an upcoming reservation.
  details: json("details").$type<WhatsAppRequestDetails | WhatsAppCancelDetails | WhatsAppAddressDetails>().notNull(),
  // cancelled: the client's cancellation of this request was approved before staff decided it.
  status: mysqlEnum("status", ["pending", "approved", "rejected", "cancelled"]).notNull().default("pending"),
  bookingId: varchar("booking_id", { length: 36 }),
  decidedAt: datetime("decided_at", { mode: "date", fsp: 3 }),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
  // How many times staff were reminded of the request while it waited for a decision, and when last.
  staffReminders: int("staff_reminders").notNull().default(0),
  staffRemindedAt: datetime("staff_reminded_at", { mode: "date", fsp: 3 }),
}, table => [
  index("whatsapp_requests_conversation_index").on(table.conversationId),
  foreignKey({ name: "whatsapp_request_conversation_fk", columns: [table.conversationId], foreignColumns: [whatsappConversations.id] }).onDelete("restrict"),
]);

// The personal booking-website link sent in the bot's first message: it opens the website for this WhatsApp number until expiresAt.
// Only the SHA-256 of the link's key is stored. flow is the website's own place in the bot's steps, kept apart from the chat's.
export const whatsappWebLinks = mysqlTable("whatsapp_web_links", {
  tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
  conversationId: varchar("conversation_id", { length: 36 }).notNull(),
  flow: json("flow").$type<WhatsAppFlow>(),
  expiresAt: datetime("expires_at", { mode: "date", fsp: 3 }).notNull(),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
  updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }).notNull(),
}, table => [
  index("whatsapp_web_links_conversation_index").on(table.conversationId),
  foreignKey({ name: "whatsapp_web_link_conversation_fk", columns: [table.conversationId], foreignColumns: [whatsappConversations.id] }).onDelete("cascade"),
]);

// One row per reservation whose reservation-day reminder was queued, so it is sent once.
export const whatsappReminders = mysqlTable("whatsapp_reminders", {
  bookingId: varchar("booking_id", { length: 36 }).primaryKey(),
  conversationId: varchar("conversation_id", { length: 36 }).notNull(),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
}, table => [
  foreignKey({ name: "whatsapp_reminder_booking_fk", columns: [table.bookingId], foreignColumns: [bookings.id] }).onDelete("cascade"),
  foreignKey({ name: "whatsapp_reminder_conversation_fk", columns: [table.conversationId], foreignColumns: [whatsappConversations.id] }).onDelete("cascade"),
]);

export const whatsappMessages = mysqlTable("whatsapp_messages", {
  // The auto-increment id is the conversation order.
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  conversationId: varchar("conversation_id", { length: 36 }).notNull(),
  direction: mysqlEnum("direction", ["inbound", "outbound"]).notNull(),
  audience: mysqlEnum("audience", ["client", "staff"]).notNull(),
  // The text, or the caption when media is set.
  body: text("body").notNull(),
  // Set when the message is a photo from the API's assets instead of text.
  media: mysqlEnum("media", ["price_list", "salon_price_list", "barber_photo"]),
  // The barber whose photo a barber_photo message sends.
  mediaBarberId: varchar("media_barber_id", { length: 36 }),
  // inbound: pending until it has been answered; outbound: pending until OpenWA accepted it.
  status: mysqlEnum("status", ["pending", "done", "failed"]).notNull(),
  // inbound: OpenWA's X-OpenWA-Idempotency-Key; outbound: the Idempotency-Key sent with every attempt.
  idempotencyKey: varchar("idempotency_key", { length: 255 }).notNull(),
  chatId: varchar("chat_id", { length: 255 }).notNull(),
  // Outbound messages of one AI turn are sent in order; a failure stops the rest of that turn.
  turnId: varchar("turn_id", { length: 36 }),
  action: json("action").$type<WhatsAppStaffAction>(),
  requestNumber: int("request_number"),
  attempts: int("attempts").notNull().default(0),
  error: varchar("error", { length: 500 }),
  openwaMessageId: varchar("openwa_message_id", { length: 255 }),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
  completedAt: datetime("completed_at", { mode: "date", fsp: 3 }),
}, table => [
  uniqueIndex("whatsapp_messages_idempotency_unique").on(table.idempotencyKey),
  index("whatsapp_messages_work_index").on(table.conversationId, table.status, table.id),
  foreignKey({ name: "whatsapp_message_conversation_fk", columns: [table.conversationId], foreignColumns: [whatsappConversations.id] }).onDelete("restrict"),
  foreignKey({ name: "whatsapp_message_request_fk", columns: [table.requestNumber], foreignColumns: [whatsappRequests.number] }).onDelete("restrict"),
]);
