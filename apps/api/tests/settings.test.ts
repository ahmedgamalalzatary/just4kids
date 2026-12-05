import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "@just4kids/db";
import { appSettings, loginAttempts } from "@just4kids/db/schema";
import { createApp } from "../src/app.js";
import { apiEnvSchema } from "../src/configs/env.js";
import { createAuth } from "../src/modules/auth/index.js";

const origin = "http://localhost:3000";
const env = apiEnvSchema.parse({ NODE_ENV: "test", DATABASE_URL: process.env.DATABASE_URL, ADMIN_PHONE: "+96555551234", ADMIN_PASSWORD: "admin1234", AUTH_SECRET: "a".repeat(64), APP_ORIGIN: origin });
const connection = createDatabase(env.DATABASE_URL);
const auth = createAuth(connection, env);
const app = createApp({ auth, connection, env });

async function adminSession() {
  const challenge = await request(app).get("/auth/csrf");
  const preloginCookie = challenge.headers["set-cookie"]?.[0]?.split(";")[0] ?? "";
  const login = await request(app).post("/auth/login").set("Origin", origin).set("Cookie", preloginCookie).set("X-CSRF-Token", challenge.body.csrfToken)
    .send({ phone: env.ADMIN_PHONE, password: env.ADMIN_PASSWORD });
  expect(login.status).toBe(200);
  const cookie = (login.headers["set-cookie"] as unknown as string[]).find(value => value.startsWith("j4k_session="))?.split(";")[0] ?? "";
  return { cookie, csrf: login.body.csrfToken as string };
}

beforeAll(async () => { await connection.db.delete(loginAttempts); await connection.db.delete(appSettings); await auth.initialize(); });
afterAll(async () => { await connection.db.delete(appSettings); await connection.pool.end(); });

describe("system settings", () => {
  it("requires administrator authentication and a CSRF token for changes", async () => {
    expect((await request(app).get("/settings")).status).toBe(401);
    const session = await adminSession();
    const missingCsrf = await request(app).put("/settings").set("Origin", origin).set("Cookie", session.cookie).send({ lateCancellationHours: 3 });
    expect(missingCsrf.status).toBe(403);
  });

  it("starts empty, so every WhatsApp cancellation is automatic", async () => {
    const session = await adminSession();
    const read = await request(app).get("/settings").set("Cookie", session.cookie);
    expect(read.status).toBe(200);
    expect(read.body).toEqual({ lateCancellationHours: null });
  });

  it("saves and clears the late cancellation hours", async () => {
    const session = await adminSession();
    const put = (body: object) => request(app).put("/settings").set("Origin", origin).set("Cookie", session.cookie).set("X-CSRF-Token", session.csrf).send(body);
    const saved = await put({ lateCancellationHours: 6 });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ lateCancellationHours: 6 });
    expect((await request(app).get("/settings").set("Cookie", session.cookie)).body).toEqual({ lateCancellationHours: 6 });
    expect((await put({ lateCancellationHours: null })).body).toEqual({ lateCancellationHours: null });
  });

  it("refuses hours that are not a whole number from 1 to 168", async () => {
    const session = await adminSession();
    const put = (body: object) => request(app).put("/settings").set("Origin", origin).set("Cookie", session.cookie).set("X-CSRF-Token", session.csrf).send(body);
    for (const lateCancellationHours of [0, -1, 1.5, 169, "3"]) expect((await put({ lateCancellationHours })).status).toBe(400);
    expect((await put({ other: 1 })).status).toBe(400);
  });
});
