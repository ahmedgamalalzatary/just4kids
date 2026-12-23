import { randomInt, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "@just4kids/db";
import { accounts, appSettings, employees, loginAttempts, visitLengths } from "@just4kids/db/schema";
import { createApp } from "../src/app.js";
import { apiEnvSchema } from "../src/configs/env.js";
import { createAuth } from "../src/modules/auth/index.js";
import { hashPassword } from "../src/lib/password.js";

const origin = "http://localhost:3000";
const env = apiEnvSchema.parse({ NODE_ENV: "test", DATABASE_URL: process.env.DATABASE_URL, ADMIN_PHONE: "+96555551234", ADMIN_PASSWORD: "admin1234", AUTH_SECRET: "a".repeat(64), APP_ORIGIN: origin });
const connection = createDatabase(env.DATABASE_URL);
const auth = createAuth(connection, env);
const app = createApp({ auth, connection, env });
// The rows the migration starts with; other test files book with them, so they are put back afterwards.
const startRows = [{ children: 1, minutes: 60, autoApprove: false }, { children: 2, minutes: 120, autoApprove: false }, { children: 3, minutes: 120, autoApprove: false }];
// A row saved without extra service minutes has none (the single value is used).
const defaults = { lateCancellationHours: null, defaultVisitMinutes: 60, extraServiceMinutes: 60, extraServiceBarberId: null, visitLengths: startRows.map(row => ({ ...row, extraMinutes: null })) };
// A barber to choose for the extra services.
const barberId = randomUUID();

async function adminSession() {
  const challenge = await request(app).get("/auth/csrf");
  const preloginCookie = challenge.headers["set-cookie"]?.[0]?.split(";")[0] ?? "";
  const login = await request(app).post("/auth/login").set("Origin", origin).set("Cookie", preloginCookie).set("X-CSRF-Token", challenge.body.csrfToken)
    .send({ phone: env.ADMIN_PHONE, password: env.ADMIN_PASSWORD });
  expect(login.status).toBe(200);
  const cookie = (login.headers["set-cookie"] as unknown as string[]).find(value => value.startsWith("j4k_session="))?.split(";")[0] ?? "";
  return { cookie, csrf: login.body.csrfToken as string };
}
async function writer() {
  const session = await adminSession();
  return (body: object) => request(app).put("/settings").set("Origin", origin).set("Cookie", session.cookie).set("X-CSRF-Token", session.csrf).send(body);
}
async function restore() {
  await connection.db.delete(appSettings);
  await connection.db.delete(visitLengths);
  await connection.db.insert(visitLengths).values(startRows);
}

beforeAll(async () => {
  await connection.db.delete(loginAttempts); await restore(); await auth.initialize();
  const now = new Date();
  await connection.db.insert(accounts).values({ id: barberId, phone: `+965${randomInt(70000000, 79999999)}`, role: "employee", passwordHash: await hashPassword("employee-password-123"), createdAt: now, updatedAt: now });
  await connection.db.insert(employees).values({ accountId: barberId, displayName: "Heneer", createdAt: now, updatedAt: now });
});
afterAll(async () => {
  await restore();
  await connection.db.delete(employees).where(eq(employees.accountId, barberId)); await connection.db.delete(accounts).where(eq(accounts.id, barberId));
  await connection.pool.end();
});

describe("system settings", () => {
  it("requires administrator authentication and a CSRF token for changes", async () => {
    expect((await request(app).get("/settings")).status).toBe(401);
    const session = await adminSession();
    const missingCsrf = await request(app).put("/settings").set("Origin", origin).set("Cookie", session.cookie).send({ lateCancellationHours: 3 });
    expect(missingCsrf.status).toBe(403);
  });

  it("starts with automatic cancellations and today's visit lengths", async () => {
    const session = await adminSession();
    const read = await request(app).get("/settings").set("Cookie", session.cookie);
    expect(read.status).toBe(200);
    expect(read.body).toEqual(defaults);
  });

  it("saves and clears the late cancellation hours, keeping the rest", async () => {
    const put = await writer();
    const saved = await put({ lateCancellationHours: 6 });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ ...defaults, lateCancellationHours: 6 });
    expect((await put({ lateCancellationHours: null })).body).toEqual(defaults);
  });

  it("replaces the visit length table and saves the other-counts and extra service lengths", async () => {
    const put = await writer();
    // Any whole number of minutes.
    const rows = [{ children: 4, minutes: 185, autoApprove: false }, { children: 1, minutes: 45, autoApprove: true }];
    const saved = await put({ visitLengths: rows, defaultVisitMinutes: 20, extraServiceMinutes: 15 });
    expect(saved.status).toBe(200);
    // Rows come back sorted by the number of children.
    expect(saved.body).toEqual({ ...defaults, defaultVisitMinutes: 20, extraServiceMinutes: 15, visitLengths: [rows[1], rows[0]].map(row => ({ ...row, extraMinutes: null })) });
    expect((await put({ extraServiceMinutes: 0 })).body.extraServiceMinutes).toBe(0);
    expect((await put({ visitLengths: [] })).body.visitLengths).toEqual([]);
    await restore();
  });

  it("saves the extra service minutes of each number of children, empty meaning the single value", async () => {
    const put = await writer();
    const rows = [{ children: 2, minutes: 60, autoApprove: false, extraMinutes: 72 }, { children: 3, minutes: 90, autoApprove: false, extraMinutes: 0 }, { children: 4, minutes: 120, autoApprove: false, extraMinutes: null }];
    const saved = await put({ visitLengths: rows });
    expect(saved.status).toBe(200);
    expect(saved.body.visitLengths).toEqual(rows);
    await restore();
  });

  it("saves and clears the barber of the extra services, keeping the rest", async () => {
    const put = await writer();
    const saved = await put({ extraServiceBarberId: barberId });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ ...defaults, extraServiceBarberId: barberId });
    expect((await put({ lateCancellationHours: 6 })).body).toEqual({ ...defaults, lateCancellationHours: 6, extraServiceBarberId: barberId });
    expect((await put({ extraServiceBarberId: null, lateCancellationHours: null })).body).toEqual(defaults);
  });

  it("refuses a barber who does not exist", async () => {
    const put = await writer();
    const unknown = await put({ extraServiceBarberId: randomUUID() });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.code).toBe("INVALID_INPUT");
  });

  it("refuses invalid values and changes nothing", async () => {
    const put = await writer();
    const row = { children: 1, minutes: 60, autoApprove: false };
    for (const body of [
      ...[0, -1, 1.5, 169, "3"].map(lateCancellationHours => ({ lateCancellationHours })),
      { defaultVisitMinutes: 45.5 }, { defaultVisitMinutes: 0 }, { defaultVisitMinutes: 481 }, { extraServiceMinutes: 20.5 }, { extraServiceMinutes: -1 }, { extraServiceMinutes: 241 }, { extraServiceBarberId: "Heneer" },
      { visitLengths: [row, row] }, { visitLengths: [{ ...row, minutes: 75.5 }] }, { visitLengths: [{ ...row, minutes: 0 }] }, { visitLengths: [{ ...row, extraMinutes: 241 }] }, { visitLengths: [{ ...row, extraMinutes: -1 }] }, { visitLengths: [{ ...row, extraMinutes: 7.5 }] }, { visitLengths: [{ ...row, children: 21 }] }, { visitLengths: [{ children: 1, minutes: 60 }] },
      { other: 1 }, {},
    ]) expect((await put(body)).status, JSON.stringify(body)).toBe(400);
    const session = await adminSession();
    expect((await request(app).get("/settings").set("Cookie", session.cookie)).body).toEqual(defaults);
  });
});
