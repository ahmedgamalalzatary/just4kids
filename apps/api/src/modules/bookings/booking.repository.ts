import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNull, or } from "drizzle-orm";
import type { createDatabase } from "@just4kids/db";
import { accounts, clients, clientAddresses, bookings, bookingVisitEvents } from "@just4kids/db/schema";
import type { Account, BookingCreate, BookingListQuery, BookingWithClientCreate } from "@just4kids/contracts";
import { bookingAddressSnapshotSchema } from "@just4kids/contracts";
import { ForbiddenError, HttpError } from "../../lib/http-error.js";
import { lockEmployee, readWorkingHours, readBlockingBookings, readTimeBlocks } from "../availability/availability.repository.js";
import { addressValues } from "../clients/client.repository.js";
import { verifyAddressArea } from "../areas/area.repository.js";
import type { Transaction } from "../availability/availability.repository.js";
import { isWindowAvailable } from "../availability/availability.service.js";
import { readTravelSettings } from "../travel/travel.repository.js";
import { fitsTravel, planDay } from "../travel/travel.service.js";
import type { DayVisit, VisitTravel } from "../travel/travel.service.js";

export function fils(price: string) { return BigInt(price.replace(".", "")); }
export function money(value: bigint) { return `${value / 1000n}.${(value % 1000n).toString().padStart(3, "0")}`; }
export function assertFutureStart(input: Pick<BookingCreate, "date" | "startTime">) {
  if (new Date(`${input.date}T${input.startTime}:00+03:00`).getTime() <= Date.now()) throw new HttpError(400, "BOOKING_START_NOT_FUTURE", "The reservation must start in the future in Kuwait");
}
const dayVisit = (row: { id: string; startTime: string; endTime: string; addressSnapshot: { area: string } }): DayVisit => ({ id: row.id, startTime: row.startTime, endTime: row.endTime, area: row.addressSnapshot.area });
export function createBookingRepository(connection: ReturnType<typeof createDatabase>) {
  const { db } = connection;
  async function get(id: string) {
    const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
    return row;
  }
  // requireTravelFit: refuse a visit that leaves too little travel time from the visit before or to the next (a WhatsApp approval); the dashboard only warns.
  async function save(input: BookingCreate, accountId: string, transaction: Transaction, newClient?: BookingWithClientCreate["client"], requireTravelFit = false) {
    const [creator] = await transaction.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, accountId), eq(accounts.role, "admin"), eq(accounts.enabled, true)));
    if (!creator) throw new ForbiddenError();
    const barber = await lockEmployee(transaction, input.employeeId);
    if (!barber) throw new HttpError(404, "EMPLOYEE_NOT_FOUND", "Employee not found");
    if (!barber.account.enabled) throw new HttpError(409, "BARBER_UNAVAILABLE", "Employee unavailable");
    if (newClient) {
      await verifyAddressArea(transaction, newClient.address);
      const createdAt = new Date();
      await transaction.insert(clients).values({ id: input.clientId, phone: newClient.phone, createdAt, updatedAt: createdAt });
      await transaction.insert(clientAddresses).values({ id: input.addressId, clientId: input.clientId, ...addressValues(newClient.address), createdAt, updatedAt: createdAt });
    }
    const [client] = await transaction.select().from(clients).where(eq(clients.id, input.clientId)).for("update");
    if (!client) throw new HttpError(404, "CLIENT_NOT_FOUND", "Client not found");
    if (!client.enabled) throw new HttpError(409, "CLIENT_DISABLED", "This client is stopped. A new reservation cannot be created");
    const [address] = await transaction.select().from(clientAddresses).where(and(eq(clientAddresses.id, input.addressId), eq(clientAddresses.clientId, input.clientId))).for("update");
    if (!address) throw new HttpError(404, "ADDRESS_NOT_FOUND", "Address not found for this client");
    const hours = await readWorkingHours(transaction, input.employeeId, input.date);
    const existing = await readBlockingBookings(transaction, input.employeeId, input.date);
    const blocks = await readTimeBlocks(transaction, input.employeeId, input.date);
    assertFutureStart(input);
    if (!isWindowAvailable({ date: input.date, startTime: input.startTime, endTime: input.endTime }, hours.days, hours.exception, existing.map(row => ({ ...row, status: row.visitStatus })), blocks)) throw new HttpError(409, "BARBER_UNAVAILABLE", "Employee unavailable during the selected window");
    if (requireTravelFit) {
      const visit = { id: "new", startTime: input.startTime, endTime: input.endTime, area: address.area };
      if (!fitsTravel(visit, existing.map(dayVisit), input.employeeId, await readTravelSettings(transaction)).fits) throw new HttpError(409, "TRAVEL_DOES_NOT_FIT", "Not enough travel time from the barber's visit before it, or to the visit after it");
    }
    const now = new Date(), id = randomUUID();
    const reference = `J4K-${id.replaceAll("-", "").toUpperCase()}`;
    const addressFields = { area: address.area, block: address.block, street: address.street, houseNumber: address.houseNumber, buildingName: address.buildingName, avenue: address.avenue, gate: address.gate, blueNumber: address.blueNumber, floor: address.floor, apartment: address.apartment, mapsUrl: address.mapsUrl };
    const booking = {
      id, reference, ...input, notes: input.notes ?? null, seenByBarberAt: null, createdBy: accountId, visitStatus: "booked" as const, visitVersion: 0,
      clientSnapshot: { phone: client.phone }, addressSnapshot: bookingAddressSnapshotSchema.parse(addressFields),
      employeeSnapshot: { id: input.employeeId, displayName: barber.employee.displayName }, createdAt: now,
    };
    await transaction.insert(bookings).values(booking);
    await transaction.insert(bookingVisitEvents).values({ id: randomUUID(), bookingId: id, version: 0, fromStatus: null, toStatus: "booked", actorType: "admin", actorAccountId: accountId, reason: null, correction: false, occurredAt: now });
    return booking;
  }
  return {
    get,
    // An old view must not clear the notification for a booking edited or reassigned while the read was pending.
    async markSeenByBarber(id: string, employeeId: string, at: Date, expectedVersion: number) {
      await db.update(bookings).set({ seenByBarberAt: at }).where(and(eq(bookings.id, id), eq(bookings.employeeId, employeeId), eq(bookings.visitVersion, expectedVersion), isNull(bookings.seenByBarberAt)));
    },
    async list(actor: Account, query: BookingListQuery) {
      // Employees only ever see their own bookings, whatever barber filter they send.
      const employeeId = actor.role === "employee" ? actor.id : query.employeeId;
      const filter = and(employeeId ? eq(bookings.employeeId, employeeId) : undefined, query.date ? eq(bookings.date, query.date) : undefined);
      // One day reads as an agenda (earliest first); the full list shows the latest dates first.
      const order = query.date ? [asc(bookings.startTime), asc(bookings.id)] : [desc(bookings.date), desc(bookings.startTime), desc(bookings.id)];
      const rows = await db.select().from(bookings).where(filter).orderBy(...order).limit(query.limit).offset(query.offset);
      const [total] = await db.select({ n: count() }).from(bookings).where(filter);
      return { rows, total: total?.n ?? 0 };
    },
    /** The travel of each listed reservation that holds its window, worked out from its barber's whole day. */
    async travel(rows: { id: string; employeeId: string; date: string; visitStatus: string }[]) {
      const blocking = rows.filter(row => ["booked", "arrived", "completed"].includes(row.visitStatus));
      const days = [...new Map(blocking.map(row => [`${row.employeeId}|${row.date}`, row])).values()];
      const result: Record<string, VisitTravel> = {};
      if (!days.length) return result;
      const [settings, visits] = await Promise.all([
        readTravelSettings(db),
        db.select({ id: bookings.id, employeeId: bookings.employeeId, date: bookings.date, startTime: bookings.startTime, endTime: bookings.endTime, addressSnapshot: bookings.addressSnapshot }).from(bookings)
          .where(and(inArray(bookings.visitStatus, ["booked", "arrived", "completed"]), or(...days.map(day => and(eq(bookings.employeeId, day.employeeId), eq(bookings.date, day.date)))))),
      ]);
      for (const day of days) {
        const plan = planDay(visits.filter(visit => visit.employeeId === day.employeeId && visit.date === day.date).map(dayVisit), day.employeeId, settings);
        for (const row of blocking) if (row.employeeId === day.employeeId && row.date === day.date && plan.has(row.id)) result[row.id] = plan.get(row.id)!;
      }
      return result;
    },
    /** Whether a visit at this time and area leaves room for travel in the barber's day; bookingId is the reservation being moved. */
    async checkTravel(query: { employeeId: string; date: string; startTime: string; endTime: string; area: string; bookingId?: string | undefined }) {
      const [settings, visits] = await Promise.all([
        readTravelSettings(db),
        db.select({ id: bookings.id, startTime: bookings.startTime, endTime: bookings.endTime, addressSnapshot: bookings.addressSnapshot }).from(bookings)
          .where(and(eq(bookings.employeeId, query.employeeId), eq(bookings.date, query.date), inArray(bookings.visitStatus, ["booked", "arrived", "completed"]))),
      ]);
      return fitsTravel({ id: query.bookingId ?? "new", startTime: query.startTime, endTime: query.endTime, area: query.area }, visits.map(dayVisit), query.employeeId, settings);
    },
    async create(input: BookingCreate, accountId: string) {
      return db.transaction(transaction => save(input, accountId, transaction));
    },
    async createWithClient(input: BookingWithClientCreate, accountId: string) {
      const { client, ...details } = input;
      const bookingInput = { ...details, clientId: randomUUID(), addressId: randomUUID() };
      return db.transaction(transaction => save(bookingInput, accountId, transaction, client));
    },
    /** Finds or creates the client by phone, adds the address, and saves the reservation; `after` commits in the same transaction. */
    async createForPhone(input: Omit<BookingCreate, "clientId" | "addressId">, client: BookingWithClientCreate["client"], accountId: string, after: (transaction: Transaction, booking: { id: string; reference: string }) => Promise<void>, options: { requireTravelFit?: boolean } = {}) {
      return db.transaction(async transaction => {
        const [existing] = await transaction.select({ id: clients.id }).from(clients).where(eq(clients.phone, client.phone)).for("update");
        const addressId = randomUUID();
        if (existing) {
          await verifyAddressArea(transaction, client.address);
          const now = new Date();
          await transaction.insert(clientAddresses).values({ id: addressId, clientId: existing.id, ...addressValues(client.address), createdAt: now, updatedAt: now });
        }
        const booking = await save({ ...input, clientId: existing?.id ?? randomUUID(), addressId }, accountId, transaction, existing ? undefined : client, options.requireTravelFit);
        await after(transaction, booking);
        return booking;
      });
    },
  };
}
export type BookingRepository = ReturnType<typeof createBookingRepository>;
