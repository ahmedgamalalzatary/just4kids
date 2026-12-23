import { randomInt, randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "@just4kids/db";
import { accounts, areas, branches, employees, governorates, governorateTravel, loginAttempts } from "@just4kids/db/schema";
import { createApp } from "../src/app.js";
import { apiEnvSchema } from "../src/configs/env.js";
import { createAuth } from "../src/modules/auth/index.js";

const origin = "http://localhost:3000";
const env = apiEnvSchema.parse({ NODE_ENV: "test", DATABASE_URL: process.env.DATABASE_URL, ADMIN_PHONE: "+96555551234", ADMIN_PASSWORD: "admin1234", AUTH_SECRET: "a".repeat(64), APP_ORIGIN: origin });
const connection = createDatabase(env.DATABASE_URL);
const auth = createAuth(connection, env);
const app = createApp({ auth, connection, env });
// The migration's governorates: Capital, Hawalli, Farwaniya, Mubarak Al-Kabeer, Ahmadi, Jahra.
const gov = (n: number) => `a1000000-0000-4000-8000-00000000000${n}`;
const suffix = randomInt(100000, 999999);
const areaIds = [randomUUID(), randomUUID()], branchId = randomUUID(), barberId = randomUUID();
let startTimes: { governorateA: string; governorateB: string; minutes: number }[] = [];

async function adminSession() {
  const challenge = await request(app).get("/auth/csrf");
  const preloginCookie = challenge.headers["set-cookie"]?.[0]?.split(";")[0] ?? "";
  const login = await request(app).post("/auth/login").set("Origin", origin).set("Cookie", preloginCookie).set("X-CSRF-Token", challenge.body.csrfToken)
    .send({ phone: env.ADMIN_PHONE, password: env.ADMIN_PASSWORD });
  expect(login.status).toBe(200);
  const cookie = (login.headers["set-cookie"] as unknown as string[]).find(value => value.startsWith("j4k_session="))?.split(";")[0] ?? "";
  return { cookie, csrf: login.body.csrfToken as string };
}
async function admin() {
  const session = await adminSession();
  const send = (method: "post" | "patch" | "put" | "delete", path: string, body?: object) => request(app)[method](path).set("Origin", origin).set("Cookie", session.cookie).set("X-CSRF-Token", session.csrf).send(body);
  return { send, read: async () => (await request(app).get("/travel").set("Cookie", session.cookie)).body };
}

beforeAll(async () => {
  await connection.db.delete(loginAttempts);
  await auth.initialize();
  startTimes = await connection.db.select().from(governorateTravel);
  const now = new Date();
  await connection.db.insert(areas).values(areaIds.map((id, index) => ({ id, name: `TravelArea${index}${suffix}`, createdAt: now, updatedAt: now })));
  await connection.db.insert(branches).values({ id: branchId, name: `TravelBranch${suffix}`, address: "x", createdAt: now, updatedAt: now });
  await connection.db.insert(accounts).values({ id: barberId, phone: `+965${randomInt(40000000, 49999999)}`, role: "employee", passwordHash: "x", createdAt: now, updatedAt: now });
  await connection.db.insert(employees).values({ accountId: barberId, displayName: `TravelBarber${suffix}`, createdAt: now, updatedAt: now });
});
afterAll(async () => {
  // Other test files read the migration's travel settings, so they are put back.
  await connection.db.delete(governorateTravel);
  if (startTimes.length) await connection.db.insert(governorateTravel).values(startTimes);
  await connection.db.delete(governorates).where(inArray(governorates.name, [`Kuwait Sea ${suffix}`, `Kuwait Sea renamed ${suffix}`]));
  await connection.db.delete(employees).where(eq(employees.accountId, barberId));
  await connection.db.delete(accounts).where(eq(accounts.id, barberId));
  await connection.db.delete(branches).where(eq(branches.id, branchId));
  await connection.db.delete(areas).where(inArray(areas.id, areaIds));
  await connection.pool.end();
});

describe("travel settings", () => {
  it("requires administrator authentication and a CSRF token for changes", async () => {
    expect((await request(app).get("/travel")).status).toBe(401);
    const session = await adminSession();
    expect((await request(app).put("/travel").set("Origin", origin).set("Cookie", session.cookie).send({ areaTimes: [] })).status).toBe(403);
  });

  it("starts with Kuwait's six governorates and the travel between them", async () => {
    const travel = await (await admin()).read();
    expect(travel.governorates.map((item: { name: string }) => item.name)).toEqual(["Ahmadi", "Capital", "Farwaniya", "Hawalli", "Jahra", "Mubarak Al-Kabeer"]);
    expect(travel.governorateTimes).toHaveLength(15);
    expect(travel.governorateTimes).toContainEqual({ a: gov(1), b: gov(6), minutes: 60 });
    expect(travel.governorateTimes).toContainEqual({ a: gov(5), b: gov(6), minutes: 120 });
    expect(travel.areas).toContainEqual({ id: areaIds[0], name: `TravelArea0${suffix}`, enabled: true, governorateId: null });
    expect(travel.branches).toContainEqual({ id: branchId, name: `TravelBranch${suffix}`, governorateId: null });
    expect(travel.barbers).toContainEqual({ id: barberId, name: `TravelBarber${suffix}`, areaId: null, branchId: null });
  });

  it("adds, renames and deletes a governorate, refusing a duplicate name", async () => {
    const { send, read } = await admin();
    const created = await send("post", "/travel/governorates", { name: ` Kuwait Sea ${suffix} ` });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({ id: expect.any(String), name: `Kuwait Sea ${suffix}` });
    expect((await send("post", "/travel/governorates", { name: "Capital" })).status).toBe(409);
    expect((await send("patch", `/travel/governorates/${created.body.id}`, { name: `Kuwait Sea renamed ${suffix}` })).body.name).toBe(`Kuwait Sea renamed ${suffix}`);
    expect((await send("patch", `/travel/governorates/${randomUUID()}`, { name: "x" })).status).toBe(404);
    // Deleting it removes its travel times and leaves its areas with no governorate.
    await send("put", "/travel", { governorateTimes: [...startTimes.map(row => ({ a: row.governorateA, b: row.governorateB, minutes: row.minutes })), { a: created.body.id, b: gov(1), minutes: 30 }], areaGovernorates: [{ areaId: areaIds[0]!, governorateId: created.body.id }] });
    expect((await send("delete", `/travel/governorates/${created.body.id}`)).status).toBe(204);
    const travel = await read();
    expect(travel.governorates.some((item: { id: string }) => item.id === created.body.id)).toBe(false);
    expect(travel.governorateTimes).toHaveLength(15);
    expect(travel.areas.find((item: { id: string }) => item.id === areaIds[0]).governorateId).toBeNull();
    expect((await send("delete", `/travel/governorates/${created.body.id}`)).status).toBe(404);
  });

  it("replaces the governorate table, storing each pair once whichever way it was sent", async () => {
    const { send, read } = await admin();
    // Any whole number of minutes.
    const saved = await send("put", "/travel", { governorateTimes: [{ a: gov(6), b: gov(2), minutes: 95 }, { a: gov(3), b: gov(3), minutes: 15 }] });
    expect(saved.status).toBe(200);
    expect(saved.body.governorateTimes).toEqual([{ a: gov(2), b: gov(6), minutes: 95 }, { a: gov(3), b: gov(3), minutes: 15 }]);
    expect((await read()).governorateTimes).toHaveLength(2);
  });

  it("sets and clears area and branch governorates, area overrides and barber bases", async () => {
    const { send } = await admin();
    const [first, second] = areaIds as [string, string];
    const saved = await send("put", "/travel", {
      areaGovernorates: [{ areaId: first, governorateId: gov(4) }, { areaId: second, governorateId: gov(5) }],
      branchGovernorates: [{ branchId, governorateId: gov(3) }],
      areaTimes: [{ a: second, b: first, minutes: 0 }],
      barberBases: [{ barberId, areaId: first, branchId: null }],
    });
    expect(saved.status).toBe(200);
    expect(saved.body.areas).toContainEqual(expect.objectContaining({ id: first, governorateId: gov(4) }));
    expect(saved.body.branches).toContainEqual(expect.objectContaining({ id: branchId, governorateId: gov(3) }));
    expect(saved.body.areaTimes).toEqual([{ a: [first, second].sort()[0], b: [first, second].sort()[1], minutes: 0 }]);
    expect(saved.body.barbers).toContainEqual(expect.objectContaining({ id: barberId, areaId: first, branchId: null }));
    const moved = await send("put", "/travel", { barberBases: [{ barberId, areaId: null, branchId }], areaGovernorates: [{ areaId: first, governorateId: null }] });
    expect(moved.body.barbers).toContainEqual(expect.objectContaining({ id: barberId, areaId: null, branchId }));
    expect(moved.body.areas).toContainEqual(expect.objectContaining({ id: first, governorateId: null }));
    // Unchanged parts stay as they were.
    expect(moved.body.areaTimes).toHaveLength(1);
    const cleared = await send("put", "/travel", { barberBases: [{ barberId, areaId: null, branchId: null }], areaTimes: [], branchGovernorates: [{ branchId, governorateId: null }] });
    expect(cleared.body.barbers).toContainEqual(expect.objectContaining({ id: barberId, areaId: null, branchId: null }));
    expect(cleared.body.areaTimes).toEqual([]);
  });

  it("refuses invalid travel settings and changes nothing", async () => {
    const { send, read } = await admin();
    const before = await read();
    const [first, second] = areaIds as [string, string];
    for (const body of [
      {}, { other: [] },
      { governorateTimes: [{ a: gov(1), b: gov(2), minutes: 45.5 }] },
      { governorateTimes: [{ a: gov(1), b: gov(2), minutes: 481 }] },
      { governorateTimes: [{ a: gov(1), b: gov(2), minutes: -1 }] },
      { governorateTimes: [{ a: gov(1), b: gov(2), minutes: 30 }, { a: gov(2), b: gov(1), minutes: 60 }] },
      { governorateTimes: [{ a: gov(1), b: randomUUID(), minutes: 30 }] },
      { areaTimes: [{ a: first, b: first, minutes: 30 }] },
      { areaGovernorates: [{ areaId: randomUUID(), governorateId: gov(1) }] },
      { barberBases: [{ barberId, areaId: first, branchId }] },
      { barberBases: [{ barberId: randomUUID(), areaId: second, branchId: null }] },
    ]) expect((await send("put", "/travel", body)).status, JSON.stringify(body)).toBe(400);
    expect(await read()).toEqual(before);
  });
});
