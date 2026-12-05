import { randomInt, randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "@just4kids/db";
import { accounts, areaGovernorates, areas, barberBases, bookings, bookingVisitEvents, branches, branchGovernorates, clientAddresses, clients, employees, employeeWorkIntervals, loginAttempts } from "@just4kids/db/schema";
import { createApp } from "../src/app.js";
import { createAuth } from "../src/modules/auth/index.js";
import { apiEnvSchema } from "../src/configs/env.js";
import { createBookingRepository } from "../src/modules/bookings/booking.repository.js";

const origin = "http://localhost:3000";
const env = apiEnvSchema.parse({ NODE_ENV: "test", DATABASE_URL: process.env.DATABASE_URL, ADMIN_PHONE: "+96555551234", ADMIN_PASSWORD: "admin1234", AUTH_SECRET: "a".repeat(64), APP_ORIGIN: origin });
const connection = createDatabase(env.DATABASE_URL), auth = createAuth(connection, env), app = createApp({ auth, connection, env });
// The migration's governorates and travel: Hawalli to Ahmadi 2 hours, Capital to Hawalli 1 hour, Capital to Ahmadi 2 hours.
const HAWALLI = "a1000000-0000-4000-8000-000000000002", AHMADI = "a1000000-0000-4000-8000-000000000005", CAPITAL = "a1000000-0000-4000-8000-000000000001";
const suffix = randomInt(100000, 999999), barberId = randomUUID(), clientId = randomUUID(), branchId = randomUUID();
const area = { salwa: { id: randomUUID(), name: `Salwa${suffix}` }, fintas: { id: randomUUID(), name: `Fintas${suffix}` }, doha: { id: randomUUID(), name: `Doha${suffix}` } };
const addressIds = { salwa: randomUUID(), fintas: randomUUID(), doha: randomUUID() };
const date = new Date(Date.UTC(2098, 5, randomInt(1, 28))).toISOString().slice(0, 10);
let admin: { cookie: string; csrf: string; id: string };
async function signIn() {
  const challenge = await request(app).get("/auth/csrf");
  const login = await request(app).post("/auth/login").set("Origin", origin).set("Cookie", challenge.headers["set-cookie"]?.[0]?.split(";")[0] ?? "").set("X-CSRF-Token", challenge.body.csrfToken).send({ phone: env.ADMIN_PHONE, password: env.ADMIN_PASSWORD });
  expect(login.status).toBe(200);
  return { cookie: (login.headers["set-cookie"] as unknown as string[]).find(value => value.startsWith("j4k_session="))!.split(";")[0]!, csrf: login.body.csrfToken as string, id: login.body.account.id as string };
}
const book = (where: keyof typeof addressIds, startTime: string, endTime: string) => request(app).post("/bookings").set("Origin", origin).set("Cookie", admin.cookie).set("X-CSRF-Token", admin.csrf)
  .send({ clientId, addressId: addressIds[where], employeeId: barberId, date, startTime, endTime, adultCount: 0, childCount: 1 });
const check = (query: Record<string, string>) => request(app).get("/bookings/travel-check").query({ employeeId: barberId, date, ...query }).set("Cookie", admin.cookie);

beforeAll(async () => {
  await connection.db.delete(loginAttempts); await auth.initialize();
  const now = new Date();
  await connection.db.insert(accounts).values({ id: barberId, phone: `+965${randomInt(40000000, 49999999)}`, role: "employee", passwordHash: "x", createdAt: now, updatedAt: now });
  await connection.db.insert(employees).values({ accountId: barberId, displayName: `Travel${suffix}`, createdAt: now, updatedAt: now });
  await connection.db.insert(employeeWorkIntervals).values(Array.from({ length: 7 }, (_, dayOfWeek) => ({ employeeId: barberId, dayOfWeek, startTime: "06:00", endTime: "23:00" })));
  await connection.db.insert(areas).values(Object.values(area).map(item => ({ ...item, createdAt: now, updatedAt: now })));
  await connection.db.insert(areaGovernorates).values([{ areaId: area.salwa.id, governorateId: HAWALLI }, { areaId: area.fintas.id, governorateId: AHMADI }, { areaId: area.doha.id, governorateId: CAPITAL }]);
  await connection.db.insert(branches).values({ id: branchId, name: `Branch${suffix}`, address: "x", createdAt: now, updatedAt: now });
  await connection.db.insert(branchGovernorates).values({ branchId, governorateId: AHMADI });
  await connection.db.insert(barberBases).values({ employeeId: barberId, branchId });
  await connection.db.insert(clients).values({ id: clientId, phone: `+965${randomInt(30000000, 39999999)}`, createdAt: now, updatedAt: now });
  // Saved with other spacing and case: reservations keep only the area's name.
  await connection.db.insert(clientAddresses).values((Object.keys(addressIds) as (keyof typeof addressIds)[]).map(key => ({ id: addressIds[key], clientId, area: ` ${area[key].name.toUpperCase()} `, block: "1", street: "1", houseNumber: "1", createdAt: now, updatedAt: now })));
  admin = await signIn();
});
afterAll(async () => {
  const ids = (await connection.db.select({ id: bookings.id }).from(bookings).where(eq(bookings.clientId, clientId))).map(row => row.id);
  if (ids.length) { await connection.db.delete(bookingVisitEvents).where(inArray(bookingVisitEvents.bookingId, ids)); await connection.db.delete(bookings).where(inArray(bookings.id, ids)); }
  await connection.db.delete(clientAddresses).where(eq(clientAddresses.clientId, clientId)); await connection.db.delete(clients).where(eq(clients.id, clientId));
  await connection.db.delete(barberBases).where(eq(barberBases.employeeId, barberId));
  await connection.db.delete(employeeWorkIntervals).where(eq(employeeWorkIntervals.employeeId, barberId));
  await connection.db.delete(employees).where(eq(employees.accountId, barberId)); await connection.db.delete(accounts).where(eq(accounts.id, barberId));
  await connection.db.delete(branches).where(eq(branches.id, branchId));
  await connection.db.delete(areas).where(inArray(areas.id, Object.values(area).map(item => item.id)));
  await connection.pool.end();
});

describe("travel on the schedule", () => {
  it("shows each reservation's travel from the visit before it, and the first from the barber's base", async () => {
    const a = (await book("salwa", "12:00", "13:00")).body, b = (await book("fintas", "21:00", "22:00")).body;
    const day = await request(app).get("/bookings").query({ date, employeeId: barberId }).set("Cookie", admin.cookie);
    expect(day.status).toBe(200);
    expect(day.body.travel[a.id]).toEqual({ minutes: 120, from: "10:00", clash: false });
    expect(day.body.travel[b.id]).toEqual({ minutes: 120, from: "19:00", clash: false });
    // A visit put in between moves the next visit's travel to start from it.
    const c = (await book("doha", "15:00", "16:00")).body;
    const again = await request(app).get("/bookings").query({ date, employeeId: barberId }).set("Cookie", admin.cookie);
    expect(again.body.travel[c.id]).toEqual({ minutes: 60, from: "14:00", clash: false });
    expect(again.body.travel[b.id]).toEqual({ minutes: 120, from: "19:00", clash: false });
    // The full list carries the same travel.
    const all = await request(app).get("/bookings").query({ employeeId: barberId }).set("Cookie", admin.cookie);
    expect(all.body.travel[c.id]).toEqual({ minutes: 60, from: "14:00", clash: false });
  });

  it("checks a time before saving, and still lets the dashboard save a reservation whose travel does not fit", async () => {
    // Salwa 12-13, Doha 15-16 and Fintas 21-22 are booked. Fintas needs 2 hours from Doha or Salwa; Doha to Doha has no travel.
    expect((await check({ startTime: "17:00", endTime: "18:00", area: area.doha.name })).body).toEqual({ fits: true, minutes: 0 });
    expect((await check({ startTime: "19:30", endTime: "20:00", area: area.doha.name })).body).toEqual({ fits: false, minutes: 0 });
    expect((await check({ startTime: "13:30", endTime: "14:00", area: area.fintas.name })).body).toEqual({ fits: false, minutes: 120 });
    expect((await check({ startTime: "13:30", endTime: "14:00" })).status).toBe(400);
    const saved = await book("fintas", "17:00", "18:00");
    expect(saved.status).toBe(201);
    const day = await request(app).get("/bookings").query({ date, employeeId: barberId }).set("Cookie", admin.cookie);
    expect(day.body.travel[saved.body.id]).toEqual({ minutes: 120, from: "15:00", clash: true });
  });

  it("refuses a WhatsApp approval whose travel does not fit", async () => {
    const repository = createBookingRepository(connection);
    const input = { employeeId: barberId, date, startTime: "13:00", endTime: "14:00", adultCount: 0, childCount: 1, specialChildCount: 0 };
    const client = { phone: `+965${randomInt(30000000, 39999999)}`, address: { areaId: area.fintas.id, area: area.fintas.name, block: "1", street: "1", houseNumber: "1" } };
    await expect(repository.createForPhone(input, client, admin.id, async () => {}, { requireTravelFit: true })).rejects.toMatchObject({ status: 409, code: "TRAVEL_DOES_NOT_FIT" });
    expect((await connection.db.select().from(clients).where(eq(clients.phone, client.phone)))).toEqual([]);
  });
});
