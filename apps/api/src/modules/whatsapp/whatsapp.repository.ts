import { randomUUID } from "node:crypto";
import { TransactionRollbackError, and, asc, desc, eq, gt, gte, inArray, isNull, like, lt, lte, ne, or, sql } from "drizzle-orm";
import type { createDatabase } from "@just4kids/db";
import { accounts, areas, bookingRevisions, bookings, branches, clientAddresses, clients, employeeExceptionIntervals, employeeScheduleExceptions, employeeTimeBlocks, employees, employeeWorkDays, employeeWorkIntervals, holidays, whatsappConversations, whatsappMessages, whatsappReminders, whatsappRequests, whatsappWebLinks } from "@just4kids/db/schema";
import type { WhatsAppAddress, WhatsAppFlow, WhatsAppRequestDetails, WhatsAppReservation, WhatsAppStaffAction } from "@just4kids/db/schema";
import type { WorkInterval } from "@just4kids/contracts";
import type { Transaction } from "../availability/availability.repository.js";
import { freeWholeHours } from "../availability/availability.service.js";
import type { Inbound, OwnMessage } from "./openwa.js";
import type { BarberVisit, Turn } from "./flow.js";
import { barberEtaMessage, visitCompletedMessage } from "./messages.js";
import { serializeBooking } from "../bookings/booking.service.js";
import { isFinished, unfinishedBooking } from "./flow.js";
import { staffMessage } from "./messages.js";
import type { DayVisit } from "../travel/travel.service.js";
import { readTravelSettings } from "../travel/travel.repository.js";

// Messages the system queues carry this key prefix; a message typed on the phone keeps OpenWA's key.
const OUR_KEY = "j4k-";
const OWN_SEND_REPORT_MS = 15 * 60_000;

function isDuplicate(error: unknown) {
  const underlying = typeof error === "object" && error !== null && "cause" in error ? error.cause : error;
  return typeof underlying === "object" && underlying !== null && "code" in underlying && underlying.code === "ER_DUP_ENTRY";
}
const affected = (result: unknown) => (Array.isArray(result) ? result[0] : result as { affectedRows?: number })?.affectedRows ?? 0;
const free = (now: Date) => or(isNull(whatsappConversations.leaseUntil), lt(whatsappConversations.leaseUntil, now));

/** A reservation's current address as the WhatsApp flow holds it. */
const asFlowAddress = ({ area, ...address }: typeof bookings.$inferSelect["addressSnapshot"]) => ({
  area, address: { block: address.block, street: address.street, houseNumber: address.houseNumber, buildingName: address.buildingName, avenue: address.avenue ?? null, gate: address.gate ?? null, blueNumber: address.blueNumber ?? null, floor: address.floor, apartment: address.apartment, mapsUrl: address.mapsUrl },
});

export function createWhatsAppRepository(connection: ReturnType<typeof createDatabase>) {
  const { db } = connection;
  return {
    /** Stores an inbound message once per OpenWA idempotency key; returns its conversation, or null for a repeat delivery. */
    async receive(inbound: Inbound, now: Date) {
      await db.insert(whatsappConversations).values({ id: randomUUID(), phone: inbound.phone, chatId: inbound.chatId, createdAt: now, updatedAt: now })
        .onDuplicateKeyUpdate({ set: { chatId: inbound.chatId, updatedAt: now } });
      const [conversation] = await db.select({ id: whatsappConversations.id }).from(whatsappConversations).where(eq(whatsappConversations.phone, inbound.phone));
      try {
        await db.insert(whatsappMessages).values({ conversationId: conversation!.id, direction: "inbound", audience: "client", body: inbound.text, status: "pending", idempotencyKey: inbound.key, chatId: inbound.chatId, createdAt: now });
      } catch (error) {
        if (isDuplicate(error)) return null;
        throw error;
      }
      return conversation!.id;
    },
    /** Takes the conversation for one worker; a crashed worker's lease simply expires. */
    async claim(id: string, now: Date, leaseMs: number, respectRetry: boolean) {
      const result = await db.update(whatsappConversations).set({ leaseUntil: new Date(now.getTime() + leaseMs) })
        .where(and(eq(whatsappConversations.id, id), free(now), respectRetry ? or(isNull(whatsappConversations.retryAt), lte(whatsappConversations.retryAt, now)) : undefined));
      return affected(result) === 1;
    },
    async release(id: string) {
      await db.update(whatsappConversations).set({ leaseUntil: null, retryAt: null, failures: 0 }).where(eq(whatsappConversations.id, id));
    },
    /** Releases after a failure and returns the failure count, used for the back-off and the give-up limit. */
    async releaseAfterFailure(id: string, retryAt: (failures: number) => Date) {
      const [row] = await db.select({ failures: whatsappConversations.failures }).from(whatsappConversations).where(eq(whatsappConversations.id, id));
      const failures = (row?.failures ?? 0) + 1;
      await db.update(whatsappConversations).set({ leaseUntil: null, failures, retryAt: retryAt(failures) }).where(eq(whatsappConversations.id, id));
      return failures;
    },
    async conversation(id: string) {
      const [row] = await db.select().from(whatsappConversations).where(eq(whatsappConversations.id, id));
      return row;
    },
    /** Conversations with unfinished work that no worker holds and whose back-off has passed. */
    async due(now: Date) {
      const rows = await db.selectDistinct({ id: whatsappConversations.id }).from(whatsappConversations)
        .innerJoin(whatsappMessages, and(eq(whatsappMessages.conversationId, whatsappConversations.id), eq(whatsappMessages.status, "pending")))
        .where(and(free(now), or(isNull(whatsappConversations.retryAt), lte(whatsappConversations.retryAt, now))));
      return rows.map(row => row.id);
    },
    async pending(id: string, direction: "inbound" | "outbound") {
      return db.select().from(whatsappMessages).where(and(eq(whatsappMessages.conversationId, id), eq(whatsappMessages.direction, direction), eq(whatsappMessages.status, "pending"))).orderBy(asc(whatsappMessages.id));
    },
    /** The client-facing conversation the AI reads: client messages and replies, without staff messages or failed messages. */
    async history(id: string, limit: number) {
      const rows = await db.select({ direction: whatsappMessages.direction, body: whatsappMessages.body }).from(whatsappMessages)
        .where(and(eq(whatsappMessages.conversationId, id), eq(whatsappMessages.audience, "client"), ne(whatsappMessages.status, "failed")))
        .orderBy(desc(whatsappMessages.id)).limit(limit);
      return rows.reverse();
    },
    /** When the client sent the message before this one, or null for their first message. */
    async previousInboundAt(id: string, beforeId: number) {
      const [row] = await db.select({ createdAt: whatsappMessages.createdAt }).from(whatsappMessages)
        .where(and(eq(whatsappMessages.conversationId, id), eq(whatsappMessages.direction, "inbound"), lt(whatsappMessages.id, beforeId)))
        .orderBy(desc(whatsappMessages.id)).limit(1);
      return row?.createdAt ?? null;
    },
    async requests(id: string) {
      return db.select({ number: whatsappRequests.number, details: whatsappRequests.details, status: whatsappRequests.status }).from(whatsappRequests).where(eq(whatsappRequests.conversationId, id)).orderBy(asc(whatsappRequests.number));
    },
    /** The client's upcoming booked reservations and undecided WhatsApp reservation requests, soonest first. */
    async openReservations(conversationId: string, phone: string, now: Date): Promise<WhatsAppReservation[]> {
      const future = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`).getTime() > now.getTime();
      const booked = await db.select({ id: bookings.id, reference: bookings.reference, date: bookings.date, startTime: bookings.startTime, endTime: bookings.endTime, name: employees.displayName, nameAr: employees.displayNameAr })
        .from(bookings).innerJoin(clients, eq(clients.id, bookings.clientId)).innerJoin(employees, eq(employees.accountId, bookings.employeeId))
        .where(and(eq(clients.phone, phone), eq(bookings.visitStatus, "booked"), gte(bookings.date, new Date(now.getTime() + 3 * 3_600_000 - 86_400_000).toISOString().slice(0, 10))));
      const waiting = await db.select({ number: whatsappRequests.number, details: whatsappRequests.details }).from(whatsappRequests)
        .where(and(eq(whatsappRequests.conversationId, conversationId), eq(whatsappRequests.status, "pending")));
      const reservations: WhatsAppReservation[] = [
        ...booked.map(row => ({ kind: "booking" as const, id: row.id, reference: row.reference, date: row.date, startTime: row.startTime, endTime: row.endTime, barber: { name: row.name, nameAr: row.nameAr } })),
        ...waiting.flatMap(({ number, details }) => details.type ? [] : [{ kind: "request" as const, number, date: details.date, startTime: details.startTime, endTime: details.endTime, barber: details.barberName ? { name: details.barberName } : null }]),
      ];
      return reservations.filter(item => future(item.date, item.startTime)).sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
    },
    /** The client's booked reservation today (Kuwait) that has not ended, the nearest first, with its barber's number when the account is enabled. */
    async visitToday(phone: string, now: Date): Promise<BarberVisit | null> {
      const kuwait = new Date(now.getTime() + 3 * 3_600_000).toISOString();
      const [row] = await db.select({ reference: bookings.reference, date: bookings.date, startTime: bookings.startTime, endTime: bookings.endTime, name: employees.displayName, phone: accounts.phone, enabled: accounts.enabled })
        .from(bookings).innerJoin(clients, eq(clients.id, bookings.clientId)).innerJoin(employees, eq(employees.accountId, bookings.employeeId)).innerJoin(accounts, eq(accounts.id, bookings.employeeId))
        .where(and(eq(clients.phone, phone), eq(bookings.visitStatus, "booked"), eq(bookings.date, kuwait.slice(0, 10)), gt(bookings.endTime, kuwait.slice(11, 16))))
        .orderBy(asc(bookings.startTime)).limit(1);
      return row ? { reference: row.reference, date: row.date, startTime: row.startTime, endTime: row.endTime, barber: { name: row.name, phone: row.enabled ? row.phone : null } } : null;
    },
    /** Today's booked reservations made before the reminder time that have not started and were not reminded yet. */
    async dueReminders(today: string, time: string, madeBefore: Date) {
      return db.select({ id: bookings.id, reference: bookings.reference, date: bookings.date, startTime: bookings.startTime, endTime: bookings.endTime, name: employees.displayName, nameAr: employees.displayNameAr, phone: clients.phone })
        .from(bookings).innerJoin(clients, eq(clients.id, bookings.clientId)).innerJoin(employees, eq(employees.accountId, bookings.employeeId))
        .leftJoin(whatsappReminders, eq(whatsappReminders.bookingId, bookings.id))
        .where(and(eq(bookings.date, today), eq(bookings.visitStatus, "booked"), gt(bookings.startTime, time), lt(bookings.createdAt, madeBefore), isNull(whatsappReminders.bookingId)));
    },
    /**
     * Queues a reservation's reminder once, in the client's last known language (Arabic when unknown), and sets the client's flow to it.
     * A client who never wrote gets a conversation with the phone's own chat. False when it was already queued.
     */
    async queueReminder(bookingId: string, phone: string, build: (language: "en" | "ar") => { state: WhatsAppFlow; reply: string }, now: Date) {
      return db.transaction(async transaction => {
        await transaction.insert(whatsappConversations).values({ id: randomUUID(), phone, chatId: `${phone.slice(1)}@c.us`, createdAt: now, updatedAt: now }).onDuplicateKeyUpdate({ set: { phone } });
        const [conversation] = await transaction.select().from(whatsappConversations).where(eq(whatsappConversations.phone, phone));
        try {
          await transaction.insert(whatsappReminders).values({ bookingId, conversationId: conversation!.id, createdAt: now });
        } catch (error) {
          if (isDuplicate(error)) transaction.rollback();
          throw error;
        }
        const [last] = await transaction.select({ details: whatsappRequests.details }).from(whatsappRequests).where(eq(whatsappRequests.conversationId, conversation!.id)).orderBy(desc(whatsappRequests.number)).limit(1);
        const { state, reply } = build(conversation!.flow?.language ?? last?.details.language ?? "ar");
        await transaction.update(whatsappConversations).set({ flow: state, updatedAt: now }).where(eq(whatsappConversations.id, conversation!.id));
        await transaction.insert(whatsappMessages).values({ conversationId: conversation!.id, direction: "outbound", audience: "client", status: "pending", turnId: randomUUID(), body: reply, idempotencyKey: `${OUR_KEY}${randomUUID()}`, chatId: conversation!.chatId, createdAt: now });
      }).then(() => true, (error: unknown) => { if (error instanceof TransactionRollbackError) return false; throw error; });
    },
    /** Inside the visit's transaction: queues the completed message in each staff number's own chat, so a client who never wrote needs none. Returns those chats. */
    async queueVisitCompleted(transaction: Transaction, bookingId: string, staff: { phone: string; chatId: string }[], now: Date) {
      const [visit] = await transaction.select({ reference: bookings.reference, date: bookings.date, startTime: bookings.startTime, endTime: bookings.endTime, barber: employees.displayName, phone: clients.phone })
        .from(bookings).innerJoin(clients, eq(clients.id, bookings.clientId)).innerJoin(employees, eq(employees.accountId, bookings.employeeId)).where(eq(bookings.id, bookingId));
      const body = visitCompletedMessage(visit!), conversationIds: string[] = [];
      for (const { phone, chatId } of staff) {
        await transaction.insert(whatsappConversations).values({ id: randomUUID(), phone, chatId, createdAt: now, updatedAt: now }).onDuplicateKeyUpdate({ set: { phone } });
        const [conversation] = await transaction.select({ id: whatsappConversations.id }).from(whatsappConversations).where(eq(whatsappConversations.phone, phone));
        await transaction.insert(whatsappMessages).values({ conversationId: conversation!.id, direction: "outbound", audience: "staff", status: "pending", turnId: randomUUID(), body, idempotencyKey: `${OUR_KEY}${randomUUID()}`, chatId, createdAt: now });
        conversationIds.push(conversation!.id);
      }
      return conversationIds;
    },
    /** The barbers, areas and salon branches the menus offer, always read from the dashboard's data. */
    async options() {
      const rows = await db.select({ id: employees.accountId, name: employees.displayName, nameAr: employees.displayNameAr, gender: employees.gender, photoUpdatedAt: employees.photoUpdatedAt }).from(employees).innerJoin(accounts, eq(accounts.id, employees.accountId)).where(eq(accounts.enabled, true)).orderBy(asc(employees.displayName));
      const barbers = rows.map(({ photoUpdatedAt, ...barber }) => ({ ...barber, photo: photoUpdatedAt !== null }));
      const enabledAreas = await db.select({ id: areas.id, name: areas.name }).from(areas).where(eq(areas.enabled, true)).orderBy(asc(areas.name));
      const salonBranches = await db.select({ id: branches.id, name: branches.name }).from(branches).orderBy(asc(branches.name));
      return { barbers, areas: enabledAreas, branches: salonBranches };
    },
    /** The client's favorite barber: the one set on the client page, else the barber of their latest reservation that was not cancelled or missed; null for a new client. */
    async favoriteBarber(phone: string) {
      const [client] = await db.select({ id: clients.id, favorite: clients.favoriteBarberId }).from(clients).where(eq(clients.phone, phone));
      if (!client) return null;
      if (client.favorite) return client.favorite;
      const [last] = await db.select({ employeeId: bookings.employeeId }).from(bookings).where(and(eq(bookings.clientId, client.id), inArray(bookings.visitStatus, ["booked", "arrived", "completed"]))).orderBy(desc(bookings.date), desc(bookings.startTime)).limit(1);
      return last?.employeeId ?? null;
    },
    travelSettings: () => readTravelSettings(db),
    /** Each barber's reservations that hold their window, by date, for the travel between visits. */
    async dayVisits(barberIds: string[], dates: string[]) {
      const days: Record<string, Record<string, DayVisit[]>> = {};
      if (!barberIds.length) return days;
      const rows = await db.select({ id: bookings.id, employeeId: bookings.employeeId, date: bookings.date, startTime: bookings.startTime, endTime: bookings.endTime, address: bookings.addressSnapshot }).from(bookings)
        .where(and(inArray(bookings.employeeId, barberIds), inArray(bookings.date, dates), inArray(bookings.visitStatus, ["booked", "arrived", "completed"])));
      for (const row of rows) ((days[row.employeeId] ??= {})[row.date] ??= []).push({ id: row.id, startTime: row.startTime, endTime: row.endTime, area: row.address.area });
      return days;
    },
    /** True when the area's WhatsApp requests always wait for staff, even when auto-approved. */
    async areaNeedsStaff(areaId: string) {
      const [area] = await db.select({ staffApproval: areas.staffApproval }).from(areas).where(eq(areas.id, areaId));
      return area?.staffApproval ?? true;
    },
    /** The addresses of the client's reservations, newest first, so the last home address can be offered again. */
    async reservationAddresses(phone: string) {
      const rows = await db.select({ address: bookings.addressSnapshot }).from(bookings).innerJoin(clients, eq(clients.id, bookings.clientId))
        .where(eq(clients.phone, phone)).orderBy(desc(bookings.createdAt)).limit(20);
      return rows.map(row => row.address);
    },
    /**
     * Inside the approval's transaction: puts the client's new address on an upcoming booked reservation, as a dashboard edit would
     * (a new client address, the reservation's snapshot, its version, and a revision). Null when it has started or is no longer booked.
     */
    async moveReservation(transaction: Transaction, bookingId: string, area: string, address: WhatsAppAddress, actorAccountId: string, reason: string, now: Date) {
      const [booking] = await transaction.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!booking || booking.visitStatus !== "booked" || new Date(`${booking.date}T${booking.startTime}:00+03:00`).getTime() <= now.getTime()) return null;
      const addressId = randomUUID();
      const snapshot = { area, block: address.block, street: address.street, houseNumber: address.houseNumber, buildingName: address.buildingName, avenue: address.avenue, gate: address.gate ?? null, blueNumber: address.blueNumber ?? null, floor: address.floor, apartment: address.apartment, mapsUrl: address.mapsUrl };
      await transaction.insert(clientAddresses).values({ id: addressId, clientId: booking.clientId, ...snapshot, createdAt: now, updatedAt: now });
      const moved = { ...booking, addressId, addressSnapshot: snapshot, visitVersion: booking.visitVersion + 1 };
      await transaction.update(bookings).set({ addressId, addressSnapshot: snapshot, visitVersion: moved.visitVersion }).where(eq(bookings.id, bookingId));
      await transaction.insert(bookingRevisions).values({ id: randomUUID(), bookingId, version: moved.visitVersion, actorAccountId, reason, occurredAt: now, before: serializeBooking(booking), after: serializeBooking(moved) });
      return booking.reference;
    },
    /** Inside the approval's transaction: the new address of a reservation request staff have not decided yet; false when it was decided first. */
    async moveWaitingRequest(transaction: Transaction, number: number, areaId: string, area: string, address: WhatsAppAddress) {
      const [request] = await transaction.select().from(whatsappRequests).where(and(eq(whatsappRequests.number, number), eq(whatsappRequests.status, "pending"))).for("update");
      if (!request || request.details.type) return false;
      await transaction.update(whatsappRequests).set({ details: { ...request.details, areaId, area, address } }).where(eq(whatsappRequests.number, number));
      return true;
    },
    /** Chats with a new booking started and left for idleMs (up to an hour ago), whose one message was not sent yet; staff-handled chats are left alone. */
    async unfinishedBookings(now: Date, idleMs: number) {
      const rows = await db.select({ id: whatsappConversations.id, phone: whatsappConversations.phone, chatId: whatsappConversations.chatId, flow: whatsappConversations.flow, updatedAt: whatsappConversations.updatedAt })
        .from(whatsappConversations)
        .where(and(eq(whatsappConversations.aiPaused, false), lte(whatsappConversations.updatedAt, new Date(now.getTime() - idleMs)), gt(whatsappConversations.updatedAt, new Date(now.getTime() - 60 * 60_000))));
      return rows.filter(row => unfinishedBooking(row.flow));
    },
    /** Queues the unfinished-booking message once and marks the booking, unless the chat moved on since it was read. */
    async queueNudge(conversation: { id: string; chatId: string; updatedAt: Date }, text: string, now: Date) {
      await db.transaction(async transaction => {
        const marked = await transaction.update(whatsappConversations).set({ flow: sql`JSON_SET(${whatsappConversations.flow}, '$.nudged', true)`, updatedAt: now })
          .where(and(eq(whatsappConversations.id, conversation.id), eq(whatsappConversations.updatedAt, conversation.updatedAt)));
        if (affected(marked) !== 1) return;
        await transaction.insert(whatsappMessages).values({ conversationId: conversation.id, direction: "outbound", audience: "client", status: "pending", turnId: randomUUID(), body: text, idempotencyKey: `${OUR_KEY}${randomUUID()}`, chatId: conversation.chatId, createdAt: now });
      });
    },
    /** Requests still waiting for a staff decision that were reminded fewer than max times, the last time (or created) at or before the given time. */
    async undecidedRequests(remindedBefore: Date, max: number) {
      return db.select({ number: whatsappRequests.number, details: whatsappRequests.details, staffReminders: whatsappRequests.staffReminders }).from(whatsappRequests)
        .where(and(eq(whatsappRequests.status, "pending"), lt(whatsappRequests.staffReminders, max), or(and(isNull(whatsappRequests.staffRemindedAt), lte(whatsappRequests.createdAt, remindedBefore)), lte(whatsappRequests.staffRemindedAt, remindedBefore))))
        .orderBy(asc(whatsappRequests.number));
    },
    /** Queues one reminder of an undecided request to the staff numbers (the header, then the request as first sent), unless it was decided or reminded since it was read. */
    async queueStaffReminder(number: number, seen: number, header: (round: number) => string, staffChatIds: string[], now: Date) {
      await db.transaction(async transaction => {
        const counted = await transaction.update(whatsappRequests).set({ staffReminders: seen + 1, staffRemindedAt: now })
          .where(and(eq(whatsappRequests.number, number), eq(whatsappRequests.status, "pending"), eq(whatsappRequests.staffReminders, seen)));
        if (affected(counted) !== 1) return;
        const [request] = await transaction.select({ conversationId: whatsappRequests.conversationId }).from(whatsappRequests).where(eq(whatsappRequests.number, number));
        const [first] = await transaction.select({ body: whatsappMessages.body }).from(whatsappMessages)
          .where(and(eq(whatsappMessages.requestNumber, number), eq(whatsappMessages.audience, "staff"), eq(whatsappMessages.direction, "outbound"))).orderBy(asc(whatsappMessages.id)).limit(1);
        const body = [header(seen + 1), first?.body].filter(Boolean).join("\n\n"), turnId = randomUUID();
        await transaction.insert(whatsappMessages).values(staffChatIds.map(chatId => ({ conversationId: request!.conversationId, direction: "outbound" as const, audience: "staff" as const, status: "pending" as const, turnId, body, idempotencyKey: `${OUR_KEY}${randomUUID()}`, chatId, requestNumber: number, createdAt: now })));
      });
    },
    /** The salon's holidays among these dates, by date, with their messages. */
    async holidays(dates: string[]) {
      if (!dates.length) return {};
      const rows = await db.select({ date: holidays.date, messageAr: holidays.messageAr, messageEn: holidays.messageEn }).from(holidays).where(inArray(holidays.date, dates));
      return Object.fromEntries(rows.map(({ date, ...messages }) => [date, messages]));
    },
    /** Each barber's free whole hours on each date, for the lists the client chooses from. */
    async freeHours(barberIds: string[], dates: string[]) {
      if (!barberIds.length) return {};
      const [work, workDays, exceptions, visits, blocks] = await Promise.all([
        db.select().from(employeeWorkIntervals).where(inArray(employeeWorkIntervals.employeeId, barberIds)),
        db.select().from(employeeWorkDays).where(inArray(employeeWorkDays.employeeId, barberIds)),
        db.select({ employeeId: employeeScheduleExceptions.employeeId, date: employeeScheduleExceptions.date, interval: employeeExceptionIntervals }).from(employeeScheduleExceptions)
          .leftJoin(employeeExceptionIntervals, eq(employeeScheduleExceptions.id, employeeExceptionIntervals.exceptionId))
          .where(and(inArray(employeeScheduleExceptions.employeeId, barberIds), inArray(employeeScheduleExceptions.date, dates))),
        db.select().from(bookings).where(and(inArray(bookings.employeeId, barberIds), inArray(bookings.date, dates))),
        db.select().from(employeeTimeBlocks).where(and(inArray(employeeTimeBlocks.employeeId, barberIds), inArray(employeeTimeBlocks.date, dates))),
      ]);
      return Object.fromEntries(barberIds.map(barberId => {
        const days = Array.from({ length: 7 }, (_, dayOfWeek) => ({
          dayOfWeek,
          intervals: workDays.some(day => day.employeeId === barberId && day.dayOfWeek === dayOfWeek && !day.active) ? [] : work.filter(item => item.employeeId === barberId && item.dayOfWeek === dayOfWeek).map(item => ({ startTime: item.startTime, endTime: item.endTime })),
        }));
        const ownVisits = visits.filter(visit => visit.employeeId === barberId).map(visit => ({ date: visit.date, startTime: visit.startTime, endTime: visit.endTime, status: visit.visitStatus }));
        const ownBlocks = blocks.filter(block => block.employeeId === barberId);
        return [barberId, Object.fromEntries(dates.map(date => {
          const rows = exceptions.filter(row => row.employeeId === barberId && row.date === date);
          const exception: WorkInterval[] | undefined = rows.length ? rows.flatMap(row => row.interval ? [{ startTime: row.interval.startTime, endTime: row.interval.endTime }] : []) : undefined;
          return [date, freeWholeHours(date, days, exception, ownVisits, ownBlocks)];
        }))];
      }));
    },
    async administrator() {
      const [admin] = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.role, "admin"), eq(accounts.enabled, true)));
      return admin?.id ?? null;
    },
    /** Saves one client message's outcome atomically: the flow, the request, the staff message (sent first), and the client reply. */
    async commitTurn(conversation: { id: string; phone: string; chatId: string }, inboundId: number, turn: Turn, staffChatIds: string[], earlierRequests: number[], now: Date) {
      return db.transaction(transaction => this.commitTurnIn(transaction, conversation, inboundId, turn, staffChatIds, earlierRequests, now))
        .then(() => true, (error: unknown) => { if (error instanceof TransactionRollbackError) return false; throw error; });
    },
    /**
     * commitTurn inside a transaction the caller owns (a reservation's cancellation), rolling it back when another worker answered first.
     * An automatic cancellation is stored as already approved, and the request it cancels at once is marked cancelled.
     * A website turn (no inbound message) leaves the chat's own flow alone and sends no photo; its reply goes to the client's
     * WhatsApp only once the request was sent, the steps before it being shown on the website.
     */
    async commitTurnIn(transaction: Transaction, conversation: { id: string; phone: string; chatId: string }, inboundId: number | null, turn: Turn, staffChatIds: string[], earlierRequests: number[], now: Date) {
      const website = inboundId === null;
      if (!website) {
        const answered = await transaction.update(whatsappMessages).set({ status: "done", completedAt: now })
          .where(and(eq(whatsappMessages.id, inboundId), eq(whatsappMessages.status, "pending")));
        // Another worker answered this message first.
        if (affected(answered) !== 1) transaction.rollback();
        await transaction.update(whatsappConversations).set({ flow: turn.state, updatedAt: now }).where(eq(whatsappConversations.id, conversation.id));
      }
      const turnId = randomUUID();
      const outbound = { conversationId: conversation.id, direction: "outbound" as const, status: "pending" as const, turnId, createdAt: now };
      if (turn.staff) {
        let action: WhatsAppStaffAction, requestNumber: number | null = null, notice = turn.staff;
        if (turn.staff.type === "new_request") {
          // An auto-approved request is stored as already approved, with the reservation it became.
          const decided = turn.staff.automatic ? { status: "approved" as const, bookingId: turn.staff.automatic.bookingId, decidedAt: now } : {};
          const [created] = await transaction.insert(whatsappRequests).values({ conversationId: conversation.id, details: turn.staff.details, ...decided, createdAt: now }).$returningId();
          requestNumber = created!.number;
          action = { ...turn.staff.details, type: "new_request", requestNumber };
        } else if (turn.staff.type === "cancel") {
          const { reservation, language, automatic } = turn.staff;
          const decided = automatic ? { status: "approved" as const, bookingId: automatic.bookingId, decidedAt: now } : {};
          const [created] = await transaction.insert(whatsappRequests).values({ conversationId: conversation.id, details: { type: "cancel", reservation, language }, ...decided, createdAt: now }).$returningId();
          requestNumber = created!.number;
          if (automatic?.waiting) {
            const cancelled = await transaction.update(whatsappRequests).set({ status: "cancelled", decidedAt: now }).where(and(eq(whatsappRequests.number, automatic.waiting), eq(whatsappRequests.status, "pending")));
            // Staff decided the request first.
            if (affected(cancelled) !== 1) transaction.rollback();
          }
          action = { type: "cancel", requestNumber, reservation };
        } else if (turn.staff.type === "address_change") {
          const { reservation, area, address, language } = turn.staff;
          const [created] = await transaction.insert(whatsappRequests).values({ conversationId: conversation.id, details: { type: "address", reservation, areaId: area.id, area: area.name, address, language }, createdAt: now }).$returningId();
          requestNumber = created!.number;
          action = { type: "address_change", requestNumber, reservation, area: area.name, address };
          // Staff see the address the reservation has now beside the new one.
          if (reservation.kind === "booking") {
            const [booking] = await transaction.select({ address: bookings.addressSnapshot }).from(bookings).where(eq(bookings.id, reservation.id));
            notice = { ...turn.staff, previous: booking ? asFlowAddress(booking.address) : null };
          } else {
            const [request] = await transaction.select({ details: whatsappRequests.details }).from(whatsappRequests).where(eq(whatsappRequests.number, reservation.number));
            notice = { ...turn.staff, previous: request && !request.details.type ? { area: request.details.area, address: request.details.address } : null };
          }
        } else if (turn.staff.type === "barber_eta") {
          // The barber is messaged once a day per client; staff are told every time.
          const { visit } = turn.staff, barberChat = visit.barber.phone ? `${visit.barber.phone.slice(1)}@c.us` : null;
          let barber: "told" | "told_earlier" | "no_phone" = "no_phone";
          if (barberChat) {
            const dayStart = new Date(`${new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10)}T00:00:00+03:00`);
            const [earlier] = await transaction.select({ id: whatsappMessages.id }).from(whatsappMessages)
              .where(and(eq(whatsappMessages.conversationId, conversation.id), eq(whatsappMessages.chatId, barberChat), gte(whatsappMessages.createdAt, dayStart))).limit(1);
            barber = earlier ? "told_earlier" : "told";
            if (!earlier) await transaction.insert(whatsappMessages).values({ ...outbound, audience: "staff", body: barberEtaMessage(visit, conversation.phone), idempotencyKey: `j4k-${randomUUID()}`, chatId: barberChat, action: { type: "barber_eta", reference: visit.reference, barber } });
          }
          notice = { ...turn.staff, barber };
          action = { type: "barber_eta", reference: visit.reference, barber };
        } else action = turn.staff;
        await transaction.insert(whatsappMessages).values(staffChatIds.map(chatId => ({ ...outbound, audience: "staff" as const, body: staffMessage(notice, conversation.phone, requestNumber, earlierRequests), idempotencyKey: `j4k-${randomUUID()}`, chatId, action, requestNumber })));
      }
      if (website && !isFinished(turn.state)) return;
      if (turn.image && !website) await transaction.insert(whatsappMessages).values({ ...outbound, audience: "client", body: turn.image.caption, media: turn.image.media, mediaBarberId: turn.image.barberId ?? null, idempotencyKey: `j4k-${randomUUID()}`, chatId: conversation.chatId });
      await transaction.insert(whatsappMessages).values({ ...outbound, audience: "client", body: turn.reply, idempotencyKey: `j4k-${randomUUID()}`, chatId: conversation.chatId });
    },
    /** Saves a new booking-website link of the conversation; only the hash of its key is kept. */
    async createWebLink(conversationId: string, tokenHash: string, expiresAt: Date, now: Date) {
      await db.insert(whatsappWebLinks).values({ tokenHash, conversationId, expiresAt, createdAt: now, updatedAt: now });
    },
    /** The link's conversation and the website's place in the steps, while the link has not expired. */
    async webLink(tokenHash: string, now: Date) {
      const [row] = await db.select({ flow: whatsappWebLinks.flow, updatedAt: whatsappWebLinks.updatedAt, conversation: { id: whatsappConversations.id, phone: whatsappConversations.phone, chatId: whatsappConversations.chatId } })
        .from(whatsappWebLinks).innerJoin(whatsappConversations, eq(whatsappConversations.id, whatsappWebLinks.conversationId))
        .where(and(eq(whatsappWebLinks.tokenHash, tokenHash), gt(whatsappWebLinks.expiresAt, now)));
      return row;
    },
    async saveWebFlow(tokenHash: string, flow: WhatsAppFlow, now: Date) {
      await db.update(whatsappWebLinks).set({ flow, updatedAt: now }).where(eq(whatsappWebLinks.tokenHash, tokenHash));
    },
    /** Website links with a new booking started and left for idleMs (up to an hour ago), whose one message was not sent yet. */
    async unfinishedWebBookings(now: Date, idleMs: number) {
      const rows = await db.select({ tokenHash: whatsappWebLinks.tokenHash, flow: whatsappWebLinks.flow, updatedAt: whatsappWebLinks.updatedAt, conversationId: whatsappConversations.id, phone: whatsappConversations.phone, chatId: whatsappConversations.chatId })
        .from(whatsappWebLinks).innerJoin(whatsappConversations, eq(whatsappConversations.id, whatsappWebLinks.conversationId))
        .where(and(eq(whatsappConversations.aiPaused, false), lte(whatsappWebLinks.updatedAt, new Date(now.getTime() - idleMs)), gt(whatsappWebLinks.updatedAt, new Date(now.getTime() - 60 * 60_000))));
      return rows.filter(row => unfinishedBooking(row.flow));
    },
    /** Queues the unfinished-booking message once for a website booking and marks it, unless the website moved on since it was read. */
    async queueWebNudge(link: { tokenHash: string; updatedAt: Date; conversationId: string; chatId: string }, text: string, now: Date) {
      await db.transaction(async transaction => {
        const marked = await transaction.update(whatsappWebLinks).set({ flow: sql`JSON_SET(${whatsappWebLinks.flow}, '$.nudged', true)`, updatedAt: now })
          .where(and(eq(whatsappWebLinks.tokenHash, link.tokenHash), eq(whatsappWebLinks.updatedAt, link.updatedAt)));
        if (affected(marked) !== 1) return;
        await transaction.insert(whatsappMessages).values({ conversationId: link.conversationId, direction: "outbound", audience: "client", status: "pending", turnId: randomUUID(), body: text, idempotencyKey: `${OUR_KEY}${randomUUID()}`, chatId: link.chatId, createdAt: now });
      });
    },
    /** Answers a message without changing a client's flow: a staff command's reply, or a client message while staff handle the chat. */
    async answerPlainly(conversation: { id: string; chatId: string }, inboundId: number, reply: string | null, now: Date, audience: "client" | "staff" = "staff") {
      await db.transaction(async transaction => {
        await transaction.update(whatsappMessages).set({ status: "done", completedAt: now }).where(and(eq(whatsappMessages.id, inboundId), eq(whatsappMessages.status, "pending")));
        if (reply) await transaction.insert(whatsappMessages).values({ conversationId: conversation.id, direction: "outbound", audience, status: "pending", turnId: randomUUID(), body: reply, idempotencyKey: `j4k-${randomUUID()}`, chatId: conversation.chatId, createdAt: now });
      });
    },
    /** The request with its client's conversation, for a staff decision. */
    async requestForDecision(number: number) {
      const [row] = await db.select({ request: whatsappRequests, conversation: whatsappConversations }).from(whatsappRequests).innerJoin(whatsappConversations, eq(whatsappConversations.id, whatsappRequests.conversationId)).where(eq(whatsappRequests.number, number));
      return row;
    },
    /** Inside the reservation's transaction: records the approval, tells the client, and finishes the staff message. An earlier decision rolls everything back. */
    async settleApproval(transaction: Transaction, number: number, bookingId: string, client: { id: string; chatId: string }, clientReply: string, staff: { id: string; chatId: string }, staffInboundId: number, staffReply: string, others: { chatIds: string[]; text: string }, now: Date) {
      const updated = await transaction.update(whatsappRequests).set({ status: "approved", bookingId, decidedAt: now }).where(and(eq(whatsappRequests.number, number), eq(whatsappRequests.status, "pending")));
      if (affected(updated) !== 1) transaction.rollback();
      await transaction.update(whatsappMessages).set({ status: "done", completedAt: now }).where(eq(whatsappMessages.id, staffInboundId));
      const outbound = { direction: "outbound" as const, status: "pending" as const, createdAt: now };
      await transaction.insert(whatsappMessages).values([
        { ...outbound, conversationId: staff.id, audience: "staff", turnId: randomUUID(), body: staffReply, idempotencyKey: `j4k-${randomUUID()}`, chatId: staff.chatId },
        { ...outbound, conversationId: client.id, audience: "client", turnId: randomUUID(), body: clientReply, idempotencyKey: `j4k-${randomUUID()}`, chatId: client.chatId, requestNumber: number },
        ...others.chatIds.map(chatId => ({ ...outbound, conversationId: client.id, audience: "staff" as const, turnId: randomUUID(), body: others.text, idempotencyKey: `j4k-${randomUUID()}`, chatId })),
      ]);
    },
    /**
     * Inside the cancellation's transaction (the reservation's own when one is cancelled): records the approval, marks a cancelled
     * request that was still waiting, tells the client, and finishes the staff message. An earlier decision rolls everything back.
     */
    async settleCancel(transaction: Transaction, number: number, bookingId: string | null, waitingRequest: number | null, client: { id: string; chatId: string }, clientReply: string, staff: { id: string; chatId: string }, staffInboundId: number, staffReply: string, others: { chatIds: string[]; text: string }, now: Date) {
      const updated = await transaction.update(whatsappRequests).set({ status: "approved", bookingId, decidedAt: now }).where(and(eq(whatsappRequests.number, number), eq(whatsappRequests.status, "pending")));
      if (affected(updated) !== 1) transaction.rollback();
      if (waitingRequest !== null) {
        const cancelled = await transaction.update(whatsappRequests).set({ status: "cancelled", decidedAt: now }).where(and(eq(whatsappRequests.number, waitingRequest), eq(whatsappRequests.status, "pending")));
        if (affected(cancelled) !== 1) transaction.rollback();
      }
      await transaction.update(whatsappMessages).set({ status: "done", completedAt: now }).where(eq(whatsappMessages.id, staffInboundId));
      const outbound = { direction: "outbound" as const, status: "pending" as const, createdAt: now };
      await transaction.insert(whatsappMessages).values([
        { ...outbound, conversationId: staff.id, audience: "staff", turnId: randomUUID(), body: staffReply, idempotencyKey: `j4k-${randomUUID()}`, chatId: staff.chatId },
        { ...outbound, conversationId: client.id, audience: "client", turnId: randomUUID(), body: clientReply, idempotencyKey: `j4k-${randomUUID()}`, chatId: client.chatId, requestNumber: number },
        ...others.chatIds.map(chatId => ({ ...outbound, conversationId: client.id, audience: "staff" as const, turnId: randomUUID(), body: others.text, idempotencyKey: `j4k-${randomUUID()}`, chatId })),
      ]);
    },
    /** Runs work in a transaction of its own; false when it rolled back because a decision came first. */
    async inTransaction(work: (transaction: Transaction) => Promise<void>) {
      return db.transaction(work).then(() => true, (error: unknown) => { if (error instanceof TransactionRollbackError) return false; throw error; });
    },
    /** The time of the chat's last message between the client and the business number before this one, from either side. */
    async lastChatAt(id: string, beforeId: number) {
      const [row] = await db.select({ createdAt: whatsappMessages.createdAt }).from(whatsappMessages)
        .where(and(eq(whatsappMessages.conversationId, id), eq(whatsappMessages.audience, "client"), ne(whatsappMessages.status, "failed"), lt(whatsappMessages.id, beforeId)))
        .orderBy(desc(whatsappMessages.id)).limit(1);
      return row?.createdAt ?? null;
    },
    async reject(number: number, client: { id: string; chatId: string }, clientReply: string, staff: { id: string; chatId: string }, staffInboundId: number, staffReply: string, others: { chatIds: string[]; text: string }, now: Date) {
      return db.transaction(async transaction => {
        const updated = await transaction.update(whatsappRequests).set({ status: "rejected", decidedAt: now }).where(and(eq(whatsappRequests.number, number), eq(whatsappRequests.status, "pending")));
        if (affected(updated) !== 1) transaction.rollback();
        await transaction.update(whatsappMessages).set({ status: "done", completedAt: now }).where(eq(whatsappMessages.id, staffInboundId));
        const outbound = { direction: "outbound" as const, status: "pending" as const, createdAt: now };
        await transaction.insert(whatsappMessages).values([
          { ...outbound, conversationId: staff.id, audience: "staff", turnId: randomUUID(), body: staffReply, idempotencyKey: `j4k-${randomUUID()}`, chatId: staff.chatId },
          { ...outbound, conversationId: client.id, audience: "client", turnId: randomUUID(), body: clientReply, idempotencyKey: `j4k-${randomUUID()}`, chatId: client.chatId, requestNumber: number },
          ...others.chatIds.map(chatId => ({ ...outbound, conversationId: client.id, audience: "staff" as const, turnId: randomUUID(), body: others.text, idempotencyKey: `j4k-${randomUUID()}`, chatId })),
        ]);
      }).then(() => true, (error: unknown) => { if (error instanceof TransactionRollbackError) return false; throw error; });
    },
    /** Replaces a pending request's details after a staff correction and sends the corrected request to every staff number; false when it was decided first. */
    async changeRequestDetails(number: number, details: WhatsAppRequestDetails, client: { id: string }, staff: { id: string; chatId: string }, staffInboundId: number, staffReply: string, others: { chatIds: string[]; text: string }, now: Date) {
      return db.transaction(async transaction => {
        const updated = await transaction.update(whatsappRequests).set({ details }).where(and(eq(whatsappRequests.number, number), eq(whatsappRequests.status, "pending")));
        if (affected(updated) !== 1) transaction.rollback();
        await transaction.update(whatsappMessages).set({ status: "done", completedAt: now }).where(eq(whatsappMessages.id, staffInboundId));
        const outbound = { direction: "outbound" as const, audience: "staff" as const, status: "pending" as const, createdAt: now, requestNumber: number };
        await transaction.insert(whatsappMessages).values([
          { ...outbound, conversationId: staff.id, turnId: randomUUID(), body: staffReply, idempotencyKey: `j4k-${randomUUID()}`, chatId: staff.chatId },
          ...others.chatIds.map(chatId => ({ ...outbound, conversationId: client.id, turnId: randomUUID(), body: others.text, idempotencyKey: `j4k-${randomUUID()}`, chatId })),
        ]);
      }).then(() => true, (error: unknown) => { if (error instanceof TransactionRollbackError) return false; throw error; });
    },
    /** Staff replied from the business phone: the AI stops for this client and the reply joins the conversation. */
    async takeOver(own: OwnMessage, now: Date) {
      const [known] = await db.select().from(whatsappConversations).where(own.phone ? or(eq(whatsappConversations.chatId, own.chatId), eq(whatsappConversations.phone, own.phone)) : eq(whatsappConversations.chatId, own.chatId));
      if (!known && !own.phone) return;
      const id = known?.id ?? randomUUID();
      // OpenWA reports the system's own sends too, sometimes before the send call returns, so its message id may not be stored yet.
      if (known) {
        const ours = await db.select({ body: whatsappMessages.body, media: whatsappMessages.media }).from(whatsappMessages).where(and(
          eq(whatsappMessages.conversationId, known.id), eq(whatsappMessages.direction, "outbound"), like(whatsappMessages.idempotencyKey, `${OUR_KEY}%`),
          or(eq(whatsappMessages.status, "pending"), gte(whatsappMessages.completedAt, new Date(now.getTime() - OWN_SEND_REPORT_MS))),
        ));
        // A photo may be reported without its caption, so any photo the system just sent counts as its own.
        if (ours.some(row => row.body.trim() === own.text || (row.media && own.media))) return;
      }
      if (known) await db.update(whatsappConversations).set({ aiPaused: true, updatedAt: now }).where(eq(whatsappConversations.id, id));
      else await db.insert(whatsappConversations).values({ id, phone: own.phone!, chatId: own.chatId, aiPaused: true, createdAt: now, updatedAt: now });
      try {
        await db.insert(whatsappMessages).values({ conversationId: id, direction: "outbound", audience: "client", body: own.text, status: "done", idempotencyKey: own.key, chatId: own.chatId, createdAt: now, completedAt: now });
      } catch (error) {
        if (!isDuplicate(error)) throw error;
      }
    },
    /** True when the AI will answer this client again; false when the number has no conversation. */
    async resumeConversation(id: string, now: Date) {
      await db.update(whatsappConversations).set({ aiPaused: false, updatedAt: now }).where(eq(whatsappConversations.id, id));
    },
    async resume(phone: string, now: Date) {
      const result = await db.update(whatsappConversations).set({ aiPaused: false, updatedAt: now }).where(eq(whatsappConversations.phone, phone));
      return affected(result) === 1;
    },
    async markSent(id: number, openwaMessageId: string | null, now: Date) {
      await db.update(whatsappMessages).set({ status: "done", openwaMessageId, completedAt: now, attempts: sql`${whatsappMessages.attempts} + 1`, error: null }).where(eq(whatsappMessages.id, id));
    },
    async markAttempt(id: number, error: string) {
      await db.update(whatsappMessages).set({ attempts: sql`${whatsappMessages.attempts} + 1`, error: error.slice(0, 500) }).where(eq(whatsappMessages.id, id));
    },
    /** Gives up on a message and on the rest of its turn: a client reply must not follow a staff message that may not have arrived. */
    async failTurn(message: { id: number; turnId: string | null }, error: string, now: Date) {
      await db.update(whatsappMessages).set({ status: "failed", error: error.slice(0, 500), completedAt: now, attempts: sql`${whatsappMessages.attempts} + 1` }).where(eq(whatsappMessages.id, message.id));
      if (message.turnId) await db.update(whatsappMessages).set({ status: "failed", error: "Not sent: an earlier message of this answer failed", completedAt: now })
        .where(and(eq(whatsappMessages.turnId, message.turnId), eq(whatsappMessages.status, "pending")));
    },
    /** Gives up on client messages the AI cannot answer and queues the staff alert, atomically so a retry cannot alert twice. */
    async giveUp(conversationId: string, inboundIds: number[], error: string, alert: string, staffChatIds: string[], now: Date) {
      return db.transaction(async transaction => {
        const failed = await transaction.update(whatsappMessages).set({ status: "failed", error: error.slice(0, 500), completedAt: now })
          .where(and(inArray(whatsappMessages.id, inboundIds), eq(whatsappMessages.status, "pending")));
        // Another worker settled these messages first.
        if (affected(failed) !== inboundIds.length) transaction.rollback();
        await transaction.insert(whatsappMessages).values(staffChatIds.map(chatId => ({ conversationId, direction: "outbound" as const, audience: "staff" as const, body: alert, status: "pending" as const, turnId: randomUUID(), idempotencyKey: `j4k-${randomUUID()}`, chatId, createdAt: now })));
      }).then(() => true, (error: unknown) => { if (error instanceof TransactionRollbackError) return false; throw error; });
    },
  };
}
export type WhatsAppRepository = ReturnType<typeof createWhatsAppRepository>;
