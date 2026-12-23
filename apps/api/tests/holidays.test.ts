import { randomInt, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase } from "@just4kids/db";
import { accounts, employees, holidays, loginAttempts } from "@just4kids/db/schema";
import { createApp } from "../src/app.js";
import { apiEnvSchema } from "../src/configs/env.js";
import { createAuth } from "../src/modules/auth/index.js";
import { hashPassword } from "../src/lib/password.js";

const origin = "http://localhost:3000";
const env = apiEnvSchema.parse({ NODE_ENV: "test", DATABASE_URL: process.env.DATABASE_URL, ADMIN_PHONE: "+96555551234", ADMIN_PASSWORD: "admin1234", AUTH_SECRET: "a".repeat(64), APP_ORIGIN: origin });
const connection = createDatabase(env.DATABASE_URL);
const auth = createAuth(connection, env);
const app = createApp({ auth, connection, env });
// A barber who signs in to the dashboard: reads the holidays, cannot change them.
const barber = { id: randomUUID(), phone: `+965${randomInt(70000000, 79999999)}`, password: "employee-password-123" };
const kuwaitToday = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);

async function session(phone: string, password: string) {
  const challenge = await request(app).get("/auth/csrf");
  const preloginCookie = challenge.headers["set-cookie"]?.[0]?.split(";")[0] ?? "";
  const login = await request(app).post("/auth/login").set("Origin", origin).set("Cookie", preloginCookie).set("X-CSRF-Token", challenge.body.csrfToken).send({ phone, password });
  expect(login.status).toBe(200);
  const cookie = (login.headers["set-cookie"] as unknown as string[]).find(value => value.startsWith("j4k_session="))?.split(";")[0] ?? "";
  return { cookie, csrf: login.body.csrfToken as string };
}
const adminSession = () => session(env.ADMIN_PHONE, env.ADMIN_PASSWORD);
const add = async (body: object, as?: { cookie: string; csrf: string }) => {
  const user = as ?? await adminSession();
  return request(app).post("/holidays").set("Origin", origin).set("Cookie", user.cookie).set("X-CSRF-Token", user.csrf).send(body);
};
const list = async (as?: { cookie: string }) => request(app).get("/holidays").set("Cookie", (as ?? await adminSession()).cookie);

beforeAll(async () => {
  await connection.db.delete(loginAttempts); await auth.initialize();
  const now = new Date();
  await connection.db.insert(accounts).values({ id: barber.id, phone: barber.phone, role: "employee", passwordHash: await hashPassword(barber.password), createdAt: now, updatedAt: now });
  await connection.db.insert(employees).values({ accountId: barber.id, displayName: "Lenny", createdAt: now, updatedAt: now });
});
beforeEach(async () => { await connection.db.delete(holidays); });
afterAll(async () => {
  await connection.db.delete(holidays);
  await connection.db.delete(employees).where(eq(employees.accountId, barber.id)); await connection.db.delete(accounts).where(eq(accounts.id, barber.id));
  await connection.pool.end();
});

describe("holidays", () => {
  it("adds holidays from today on, with an Arabic message and an optional English one, listed in date order", async () => {
    const later = await add({ date: "2099-01-01", messageAr: "  اليوم عطلة، شكراً  ", messageEn: "Merry Christmas! We are closed today, please choose another day." });
    expect(later.status).toBe(201);
    expect(later.body).toEqual({ date: "2099-01-01", messageAr: "اليوم عطلة، شكراً", messageEn: "Merry Christmas! We are closed today, please choose another day." });
    // An empty English message is no English message.
    expect((await add({ date: kuwaitToday(), messageAr: "عطلة", messageEn: "  " })).body).toEqual({ date: kuwaitToday(), messageAr: "عطلة", messageEn: null });
    expect((await add({ date: "2098-12-31", messageAr: "عطلة" })).status).toBe(201);
    const read = await list();
    expect(read.status).toBe(200);
    expect(read.body.holidays.map((holiday: { date: string }) => holiday.date)).toEqual([kuwaitToday(), "2098-12-31", "2099-01-01"]);
  });

  it("lists only today's and later holidays", async () => {
    await connection.db.insert(holidays).values({ date: "2020-01-01", messageAr: "عطلة", createdAt: new Date() });
    await add({ date: "2099-01-01", messageAr: "عطلة" });
    expect((await list()).body.holidays.map((holiday: { date: string }) => holiday.date)).toEqual(["2099-01-01"]);
  });

  it("refuses a past day, a day already added and invalid messages", async () => {
    expect((await add({ date: "2020-01-01", messageAr: "عطلة" })).body.error.code).toBe("HOLIDAY_IN_PAST");
    expect((await add({ date: "2099-01-01", messageAr: "عطلة" })).status).toBe(201);
    const twice = await add({ date: "2099-01-01", messageAr: "عطلة ثانية" });
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe("HOLIDAY_EXISTS");
    for (const body of [{ date: "2099-01-02", messageAr: "  " }, { date: "2099-01-02" }, { date: "2099-02-30", messageAr: "عطلة" }, { date: "2099-01-02", messageAr: "x".repeat(1001) }, { date: "2099-01-02", messageAr: "عطلة", other: 1 }]) {
      expect((await add(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await list()).body.holidays).toHaveLength(1);
  });

  it("removes a holiday", async () => {
    await add({ date: "2099-01-01", messageAr: "عطلة" });
    const admin = await adminSession();
    const removed = await request(app).delete("/holidays/2099-01-01").set("Origin", origin).set("Cookie", admin.cookie).set("X-CSRF-Token", admin.csrf);
    expect(removed.status).toBe(204);
    expect((await list()).body.holidays).toEqual([]);
    expect((await request(app).delete("/holidays/2099-01-01").set("Origin", origin).set("Cookie", admin.cookie).set("X-CSRF-Token", admin.csrf)).status).toBe(404);
  });

  it("lets staff read the holidays, and only administrators change them", async () => {
    expect((await request(app).get("/holidays")).status).toBe(401);
    await add({ date: "2099-01-01", messageAr: "عطلة" });
    const staff = await session(barber.phone, barber.password);
    expect((await list(staff)).body.holidays).toHaveLength(1);
    expect((await add({ date: "2099-01-02", messageAr: "عطلة" }, staff)).status).toBe(403);
    expect((await request(app).delete("/holidays/2099-01-01").set("Origin", origin).set("Cookie", staff.cookie).set("X-CSRF-Token", staff.csrf)).status).toBe(403);
    const admin = await adminSession();
    expect((await request(app).post("/holidays").set("Origin", origin).set("Cookie", admin.cookie).send({ date: "2099-01-02", messageAr: "عطلة" })).status).toBe(403);
    expect((await list()).body.holidays).toHaveLength(1);
  });
});
