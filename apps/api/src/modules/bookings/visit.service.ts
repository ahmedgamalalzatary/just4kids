import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { createDatabase } from "@just4kids/db";
import { accounts, bookings, bookingVisitEvents, bookingMessages } from "@just4kids/db/schema";
import type { Account, VisitStatus, VisitCorrection, VisitTransition } from "@just4kids/contracts";
import { visitCorrectionSchema, visitTransitionSchema, visitEventResponseSchema, bookingMessageResponseSchema } from "@just4kids/contracts";
import { ForbiddenError, HttpError } from "../../lib/http-error.js";
import { lockEmployee, readBlockingBookings, readWorkingHours, readTimeBlocks } from "../availability/availability.repository.js";
import type { Transaction } from "../availability/availability.repository.js";
import { isWindowAvailable } from "../availability/availability.service.js";
import { serializeBooking } from "./booking.service.js";

const blocking = new Set<VisitStatus>(["booked", "arrived", "completed"]);
const allowed: Partial<Record<VisitStatus, VisitStatus[]>> = { booked: ["arrived", "completed", "cancelled", "no_show"], arrived: ["completed", "cancelled", "no_show"] };
// Older bookings may predate visit events; creation is still recoverable from their creator and timestamp.
export function serializeVisitHistory(booking: Pick<typeof bookings.$inferSelect, "id" | "createdBy" | "createdAt">, rows: (typeof bookingVisitEvents.$inferSelect)[]) {
  const events = rows.map(event => visitEventResponseSchema.parse({ ...event, occurredAt: event.occurredAt.toISOString() }));
  if (!events.some(event => event.fromStatus === null)) events.unshift(visitEventResponseSchema.parse({
    id: booking.id, bookingId: booking.id, version: 0, fromStatus: null, toStatus: "booked",
    actorType: "admin", actorAccountId: booking.createdBy, reason: null, correction: false,
    occurredAt: booking.createdAt.toISOString(),
  }));
  return events;
}
/** Tells staff when a barber completes a visit: queue joins the visit's transaction and returns what to send once it committed. */
export type VisitCompletedNotifier = { queue: (transaction: Transaction, bookingId: string) => Promise<string[]>; send: (queued: string[]) => void };
export function createVisitService(connection: ReturnType<typeof createDatabase>, completed?: VisitCompletedNotifier) {
  const { db } = connection;
  // after: runs in the same transaction once the status changed, so its own records commit or roll back with it.
  async function change(id: string, input: VisitTransition | VisitCorrection, account: Pick<Account, "id" | "role">, correction: boolean, after?: (transaction: Transaction) => Promise<void>) {
    const [identity] = await db.select({ employeeId: bookings.employeeId }).from(bookings).where(eq(bookings.id, id));
    if (!identity) throw new HttpError(404, "NOT_FOUND", "Reservation not found");
    return db.transaction(async transaction => {
      // Account/employee first, then booking/invoice: the same lock order as booking creation and schedule changes.
      const barber = await lockEmployee(transaction, identity.employeeId);
      const [booking] = await transaction.select().from(bookings).where(eq(bookings.id, id)).for("update");
      if (!barber || !booking) throw new HttpError(404, "NOT_FOUND", "Reservation not found");
      if (booking.employeeId !== identity.employeeId) throw new HttpError(409, "VISIT_CONFLICT", "The reservation changed. Reload it");
      const [currentActor] = await transaction.select({ role: accounts.role }).from(accounts).where(and(eq(accounts.id, account.id), eq(accounts.enabled, true)));
      if (!currentActor || currentActor.role !== account.role || (account.role === "employee" && account.id !== booking.employeeId) || (correction && account.role !== "admin")) throw new ForbiddenError();
      if (booking.visitVersion !== input.expectedVersion) throw new HttpError(409, "VISIT_CONFLICT", "The visit status changed. Reload the reservation");
      const now = Date.now(), start = Date.parse(`${booking.date}T${booking.startTime}:00+03:00`), end = Date.parse(`${booking.date}T${booking.endTime}:00+03:00`);
      if (booking.visitStatus === input.status || (!correction && !allowed[booking.visitStatus]?.includes(input.status))) throw new HttpError(409, "INVALID_VISIT_TRANSITION", "Visit status change is not allowed");
      if (!correction && ((["arrived", "completed"].includes(input.status) && now < start) || (input.status === "no_show" && now < end))) throw new HttpError(409, "VISIT_TOO_EARLY", "It is too early to record this status");
      if (correction && blocking.has(input.status)) {
        const hours = await readWorkingHours(transaction, booking.employeeId, booking.date);
        const existing = await readBlockingBookings(transaction, booking.employeeId, booking.date);
        const blocks = await readTimeBlocks(transaction, booking.employeeId, booking.date);
        const window = { date: booking.date, startTime: booking.startTime, endTime: booking.endTime };
        if (!barber.account.enabled || !isWindowAvailable(window, hours.days, hours.exception, existing.filter(row => row.id !== booking.id).map(row => ({ ...row, status: row.visitStatus })), blocks)) throw new HttpError(409, "BARBER_UNAVAILABLE", "Cannot restore the visit because the employee is unavailable");
      }
      const version = booking.visitVersion + 1;
      await transaction.update(bookings).set({ visitStatus: input.status, visitVersion: version }).where(eq(bookings.id, id));
      await transaction.insert(bookingVisitEvents).values({ id: randomUUID(), bookingId: id, version, fromStatus: booking.visitStatus, toStatus: input.status,
        actorType: account.role, actorAccountId: account.id,
        reason: input.reason ?? null, correction, occurredAt: new Date(now) });
      if (after) await after(transaction);
      return serializeBooking({ ...booking, visitStatus: input.status, visitVersion: version });
    });
  }
  return {
    async transition(id: string, body: unknown, account: Account) {
      const input = visitTransitionSchema.parse(body);
      // Only the barber's own completion is news to staff; the administrator is staff.
      if (!completed || input.status !== "completed" || account.role !== "employee") return change(id, input, account, false);
      let queued: string[] = [];
      const booking = await change(id, input, account, false, async transaction => { queued = await completed.queue(transaction, id); });
      completed.send(queued);
      return booking;
    },
    /** Cancels a reservation for a client's WhatsApp cancellation that staff approved, recorded as the administrator. */
    async cancelForClient(id: string, administratorId: string, reason: string, after: (transaction: Transaction) => Promise<void>) {
      const [booking] = await db.select({ version: bookings.visitVersion }).from(bookings).where(eq(bookings.id, id));
      if (!booking) throw new HttpError(404, "NOT_FOUND", "Reservation not found");
      return change(id, { status: "cancelled", expectedVersion: booking.version, reason }, { id: administratorId, role: "admin" }, false, after);
    },
    correct: (id: string, body: unknown, account: Account) => change(id, visitCorrectionSchema.parse(body), account, true),
    async history(id: string, account: Account) {
      return db.transaction(async transaction => {
        const [booking] = await transaction.select().from(bookings).where(eq(bookings.id, id)).for("share");
        if (!booking) throw new HttpError(404, "NOT_FOUND", "Reservation not found");
        if (account.role !== "admin" && account.id !== booking.employeeId) throw new ForbiddenError();
        const events = await transaction.select().from(bookingVisitEvents).where(eq(bookingVisitEvents.bookingId, id)).orderBy(asc(bookingVisitEvents.version));
        const messages = await transaction.select().from(bookingMessages).where(eq(bookingMessages.bookingId, id)).orderBy(asc(bookingMessages.occurredAt));
        return {
          events: serializeVisitHistory(booking, events),
          messages: messages.map(message => bookingMessageResponseSchema.parse({ ...message, occurredAt: message.occurredAt.toISOString() })),
        };
      });
    },
  };
}
