import { createHmac, randomInt, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, inArray } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase } from "@just4kids/db";
import type { WebBookingInput, WebBookingView } from "@just4kids/contracts";
import { accounts, appSettings, areas, bookingRevisions, bookings, bookingVisitEvents, clientAddresses, clients, employeeWorkDays, employeeWorkIntervals, employees, visitLengths, whatsappConversations, whatsappMessages, whatsappRequests, whatsappWebLinks } from "@just4kids/db/schema";
import { createApp } from "../src/app.js";
import { createAuth } from "../src/modules/auth/index.js";
import { apiEnvSchema } from "../src/configs/env.js";
import { UNFINISHED_BOOKING_TEXT } from "../src/modules/whatsapp/flow.js";
import { createWhatsApp } from "../src/modules/whatsapp/index.js";
import { webLinkHash } from "../src/modules/whatsapp/whatsapp.service.js";

const secret = "w".repeat(32);
const sessionId = "8f3c2b1a-9d4e-4c7a-8b2f-1e6d5a4c3b2a";
const staff = `+965${randomInt(60000000, 69999999)}`;
const env = apiEnvSchema.parse({
  NODE_ENV: "test", DATABASE_URL: process.env.DATABASE_URL, ADMIN_PHONE: "+96555551234", ADMIN_PASSWORD: "admin1234", AUTH_SECRET: "a".repeat(64),
  OPENWA_BASE_URL: "http://openwa.test", OPENWA_API_KEY: "openwa-key", OPENWA_SESSION_ID: sessionId, OPENWA_WEBHOOK_SECRET: secret,
  STAFF_WHATSAPP_NUMBER: staff, AI_BASE_URL: "http://ai.test/v1", AI_API_KEY: "ai-key", AI_MODEL: "model-1",
});
const connection = createDatabase(env.DATABASE_URL);
const auth = createAuth(connection, env);
const phones: string[] = [];
const barberId = randomUUID(), barberName = `WebBarber${randomInt(100000, 999999)}`, areaName = `WebArea${randomInt(100000, 999999)}`;
const uploadsDir = mkdtempSync(join(tmpdir(), "j4k-web-uploads-"));
const origin = env.APP_ORIGIN;

type Sent = { chatId: string; text: string };
function harness() {
  const sent: Sent[] = [];
  let clock = new Date();
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input), body = init?.body ? JSON.parse(String(init.body)) : null;
    if (url.startsWith(`http://openwa.test/api/sessions/${sessionId}/messages/`)) {
      sent.push({ chatId: body.chatId, text: body.text ?? body.caption });
      return Response.json({ messageId: `m-${sent.length}`, timestamp: 1 }, { status: 201 });
    }
    throw new Error(`unexpected request to ${url}`);
  };
  const whatsapp = createWhatsApp(connection, env.whatsapp!, { fetch: fetcher, prompt: "OWNER RULES", now: () => clock, uploadsDir, webBookingUrl: `${origin}/book` });
  return { app: createApp({ auth, connection, env, whatsapp }), whatsapp, sent, advance: (ms: number) => { clock = new Date(clock.getTime() + ms); } };
}
let h: ReturnType<typeof harness>, keyCounter = 0;

function deliver(phone: string, text: string) {
  const key = `msg_web_${Date.now()}_${keyCounter++}`, digits = phone.slice(1);
  const raw = JSON.stringify({ event: "message.received", timestamp: "2026-12-26T09:00:00.000Z", sessionId, idempotencyKey: key, deliveryId: "dlv_1",
    data: { id: `false_${digits}@c.us_${key}`, from: `${digits}@c.us`, to: "96590000000@c.us", chatId: `${digits}@c.us`, body: text, type: "text", fromMe: false, isGroup: false, kind: "individual", timestamp: 1 } });
  return request(h.app).post("/whatsapp/webhook").set("Content-Type", "application/json").set("X-OpenWA-Signature", `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`).send(raw);
}
/** A new client who wrote once on WhatsApp, with the key of the link the first message gave them. */
async function linked() {
  const phone = `+965${randomInt(50000000, 59999999)}`, chatId = `${phone.slice(1)}@c.us`;
  phones.push(phone);
  await deliver(phone, "مرحبا");
  await h.whatsapp.idle();
  const first = h.sent.find(item => item.chatId === chatId)!.text;
  const token = new RegExp(`${origin}/book/([A-Za-z0-9_-]{22})`).exec(first)![1]!;
  // The page opens the link first, as the website does.
  await view(token);
  return { phone, chatId, token, first };
}
const view = async (token: string) => (await request(h.app).get(`/web-booking/${token}`)).body.view as WebBookingView;
async function answer(token: string, ...inputs: WebBookingInput[]) {
  let last: WebBookingView | undefined;
  for (const input of inputs) {
    const response = await request(h.app).post(`/web-booking/${token}`).set("Origin", origin).send(input);
    expect(response.status).toBe(200);
    last = response.body.view;
  }
  await h.whatsapp.idle();
  return last!;
}
const choice = (screen: WebBookingView, label: string) => ({ choice: screen.options.find(option => option.label === label)!.choice });
const address = { block: "3", street: "5", houseNumber: "12" };
/** From the language list to the summary to confirm: one boy, no extra service, tomorrow's first start time, at home in the test area. */
async function toSummary(token: string, secondPhone?: string) {
  const days = await answer(token, { choice: 1 }, { choice: 1 }, { choice: 1 }, { count: 1 }, { choice: 1 });
  const times = await answer(token, { choice: days.options.find(option => option.value && option.choice === 2)?.choice ?? 1 });
  const suggest = await answer(token, { choice: times.options[0]!.choice }, { choice: 1 }, { area: areaName }, { address, mapsUrl: null, ...(secondPhone ? { secondPhone } : {}) });
  expect(suggest.step).toBe("suggest");
  return answer(token, { choice: 1 });
}
async function stored(phone: string) {
  const [conversation] = await connection.db.select().from(whatsappConversations).where(eq(whatsappConversations.phone, phone));
  const messages = await connection.db.select().from(whatsappMessages).where(eq(whatsappMessages.conversationId, conversation!.id)).orderBy(whatsappMessages.id);
  const requests = await connection.db.select().from(whatsappRequests).where(eq(whatsappRequests.conversationId, conversation!.id));
  return { conversation: conversation!, messages, requests };
}

beforeAll(async () => {
  await auth.initialize();
  const now = new Date();
  await connection.db.insert(accounts).values({ id: barberId, phone: `+965${randomInt(70000000, 79999999)}`, role: "employee", passwordHash: "x", createdAt: now, updatedAt: now });
  await connection.db.insert(employees).values({ accountId: barberId, displayName: barberName, createdAt: now, updatedAt: now });
  await connection.db.insert(areas).values({ id: randomUUID(), name: areaName, createdAt: now, updatedAt: now });
  for (let day = 0; day < 7; day++) {
    await connection.db.insert(employeeWorkDays).values({ employeeId: barberId, dayOfWeek: day, active: true });
    await connection.db.insert(employeeWorkIntervals).values({ employeeId: barberId, dayOfWeek: day, startTime: "00:00", endTime: "23:59" });
  }
  mkdirSync(join(uploadsDir, "employee-photos"), { recursive: true });
  writeFileSync(join(uploadsDir, "employee-photos", `${barberId}.jpg`), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
});
beforeEach(async () => { await connection.db.update(whatsappMessages).set({ status: "failed" }).where(eq(whatsappMessages.status, "pending")); await connection.db.delete(appSettings); h = harness(); });
afterAll(async () => {
  const booked = await connection.db.select({ id: bookings.id, clientId: bookings.clientId }).from(bookings).where(eq(bookings.employeeId, barberId));
  if (booked.length) {
    await connection.db.delete(bookingVisitEvents).where(inArray(bookingVisitEvents.bookingId, booked.map(row => row.id)));
    await connection.db.delete(bookingRevisions).where(inArray(bookingRevisions.bookingId, booked.map(row => row.id)));
    await connection.db.delete(bookings).where(inArray(bookings.id, booked.map(row => row.id)));
    const clientIds = [...new Set(booked.map(row => row.clientId))];
    await connection.db.delete(clientAddresses).where(inArray(clientAddresses.clientId, clientIds));
    await connection.db.delete(clients).where(inArray(clients.id, clientIds));
  }
  await connection.db.delete(employeeWorkIntervals).where(eq(employeeWorkIntervals.employeeId, barberId));
  await connection.db.delete(employeeWorkDays).where(eq(employeeWorkDays.employeeId, barberId));
  await connection.db.delete(employees).where(eq(employees.accountId, barberId));
  await connection.db.delete(accounts).where(eq(accounts.id, barberId));
  await connection.db.delete(areas).where(eq(areas.name, areaName));
  const conversations = await connection.db.select({ id: whatsappConversations.id }).from(whatsappConversations).where(inArray(whatsappConversations.phone, [...phones, staff]));
  const ids = conversations.map(row => row.id);
  if (ids.length) {
    await connection.db.delete(whatsappWebLinks).where(inArray(whatsappWebLinks.conversationId, ids));
    await connection.db.delete(whatsappMessages).where(inArray(whatsappMessages.conversationId, ids));
    await connection.db.delete(whatsappRequests).where(inArray(whatsappRequests.conversationId, ids));
    await connection.db.delete(whatsappConversations).where(inArray(whatsappConversations.id, ids));
  }
  rmSync(uploadsDir, { recursive: true, force: true });
  await connection.pool.end();
});

describe("Booking website", () => {
  it("offers a personal link in the first WhatsApp message, and keeps only its hash", async () => {
    const { phone, token, first } = await linked();
    expect(first).toMatch(new RegExp(`^هلا فيك نورتنا ✨\\nمعاك يوسف، مساعدك من Just4Kids، وأنا وياك خطوة بخطوة لين نخلص الحجز 💛\\n\\nتبي تكمل الحجز شلون؟\\n\\nمن الموقع، اضغط هني:\\n${origin}/book/${token}\\n\\nأو نكمل هني بالواتساب، بس اختر اللغة اللي تبيها:\\n\\n1\\. English\\n2\\. العربية`));
    const { conversation } = await stored(phone);
    const links = await connection.db.select().from(whatsappWebLinks).where(eq(whatsappWebLinks.conversationId, conversation.id));
    expect(links.map(link => link.tokenHash)).toEqual([webLinkHash(token)]);
    expect(JSON.stringify(links)).not.toContain(token);
    expect(await view(token)).toMatchObject({ step: "language", finished: false, options: [{ choice: 1, label: "English" }, { choice: 2, label: "العربية" }] });
  });

  it("refuses an unknown, malformed or expired link", async () => {
    const { token } = await linked();
    for (const key of ["A".repeat(22), "short", `${token}x`]) {
      const response = await request(h.app).get(`/web-booking/${key}`);
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("LINK_EXPIRED");
    }
    h.advance(24 * 3_600_000 + 1);
    expect((await request(h.app).get(`/web-booking/${token}`)).status).toBe(404);
  });

  it("refuses answers from another site and answers that are not an input", async () => {
    const { token } = await linked();
    expect((await request(h.app).post(`/web-booking/${token}`).set("Origin", "https://evil.example").send({ choice: 1 })).status).toBe(403);
    const invalid = await request(h.app).post(`/web-booking/${token}`).set("Origin", origin).send({ choice: 1, extra: true });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("INVALID_INPUT");
  });

  it("sends a booking request to staff exactly as the chat does, and only the final reply to the client's WhatsApp", async () => {
    const { phone, chatId, token } = await linked();
    const summary = await toSummary(token, "50000000");
    expect(summary.step).toBe("confirm");
    expect(summary.message).toContain("📱 2nd mobile: 50000000");
    expect(summary.message).toMatch(/^Please confirm your request:/);
    expect(summary.options.map(option => option.label)).toEqual(["Confirm ✅", "Start over ❌", "Back to the previous step"]);
    // The steps so far stay on the website: the client's WhatsApp has only the first message.
    expect(h.sent.filter(item => item.chatId === chatId)).toHaveLength(1);
    const done = await answer(token, choice(summary, "Confirm ✅"));
    expect(done).toMatchObject({ finished: true, language: "en", options: [], message: "✅ Your request was sent to our team. They will contact you to confirm." });
    const { conversation, requests } = await stored(phone);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ status: "pending", details: { children: 1, area: areaName, address: { block: "3", street: "5", houseNumber: "12" }, language: "en", secondPhone: "50000000" } });
    expect(h.sent.filter(item => item.chatId === chatId).map(item => item.text)).toEqual([expect.stringContaining("معاك يوسف"), "✅ Your request was sent to our team. They will contact you to confirm."]);
    const toStaff = h.sent.filter(item => item.chatId === `${staff.slice(1)}@c.us`).at(-1)!.text;
    expect(toStaff).toContain(`#${requests[0]!.number}`);
    expect(toStaff).toContain("رقم الجوال الثاني: 50000000");
    // The chat keeps its own place.
    expect(conversation.flow).toMatchObject({ step: "language", language: null });
    // A finished website starts again at the language list.
    expect((await view(token)).step).toBe("language");
  });

  it("books at once when the dashboard auto-approves the number of children, then cancels at once outside the late hours", async () => {
    await connection.db.update(visitLengths).set({ autoApprove: true }).where(eq(visitLengths.children, 1));
    try {
      const { phone, chatId, token } = await linked();
      const done = await answer(token, choice(await toSummary(token, "+96550000000"), "Confirm ✅"));
      expect(done.message).toMatch(/^✅ Your reservation is confirmed\./);
      const [booking] = await connection.db.select().from(bookings).innerJoin(clients, eq(clients.id, bookings.clientId)).where(eq(clients.phone, phone));
      expect(booking!.bookings.visitStatus).toBe("booked");
      // The 2nd mobile number is a note on the reservation, as the hospital location is.
      expect(booking!.bookings.notes).toBe("رقم الجوال الثاني: +96550000000");

      // Back to the start; a new booking is refused while one is upcoming, with the chat's message.
      expect((await view(token)).step).toBe("language");
      const refused = await answer(token, { choice: 1 }, { choice: 1 });
      expect(refused.step).toBe("menu");
      expect(refused.message).toMatch(/^⚠️ You already have an upcoming reservation/);

      const sure = await answer(token, choice(refused, "Cancel a reservation"));
      expect(sure.step).toBe("cancelConfirm");
      const cancelled = await answer(token, choice(sure, "Yes, cancel it"));
      expect(cancelled).toMatchObject({ finished: true });
      expect(cancelled.message).toMatch(/^✅ Your reservation was cancelled\./);
      const [after] = await connection.db.select().from(bookings).where(eq(bookings.id, booking!.bookings.id));
      expect(after!.visitStatus).toBe("cancelled");
      expect(h.sent.filter(item => item.chatId === chatId).at(-1)!.text).toMatch(/^✅ Your reservation was cancelled\./);
    } finally {
      await connection.db.update(visitLengths).set({ autoApprove: false }).where(eq(visitLengths.children, 1));
    }
  });

  it("sends a reservation's new address to staff, as the chat does", async () => {
    await connection.db.update(visitLengths).set({ autoApprove: true }).where(eq(visitLengths.children, 1));
    try {
      const { phone, token } = await linked();
      await answer(token, choice(await toSummary(token), "Confirm ✅"));
      await view(token);
      const verify = await answer(token, { choice: 1 }, { choice: 5 });
      expect(verify.step).toBe("verify");
      const asked = await answer(token, choice(verify, "Change address"), { area: areaName }, { address: { block: "9", street: "8", houseNumber: "7" }, mapsUrl: null });
      expect(asked.step).toBe("addressConfirm");
      const sent = await answer(token, choice(asked, "Confirm ✅"));
      expect(sent).toMatchObject({ finished: true, message: "✅ Your address change was sent to our team. We will tell you once it is approved." });
      const { requests } = await stored(phone);
      expect(requests.at(-1)).toMatchObject({ status: "pending", details: { type: "address", area: areaName, address: { block: "9" } } });
    } finally {
      await connection.db.update(visitLengths).set({ autoApprove: false }).where(eq(visitLengths.children, 1));
    }
  });

  it("starts again at the language list after a long silence, as the chat does", async () => {
    const { token } = await linked();
    expect((await answer(token, { choice: 1 }, { choice: 1 })).step).toBe("who");
    expect((await view(token)).step).toBe("who");
    h.advance(16 * 60_000);
    expect((await view(token)).step).toBe("language");
  });

  it("does not apply an answer to a screen left idle, and shows the language list instead", async () => {
    const { token } = await linked();
    await answer(token, { choice: 1 }, { choice: 1 });
    h.advance(16 * 60_000);
    const restarted = await answer(token, { choice: 2 });
    expect(restarted).toMatchObject({ step: "language", language: null });
    expect((await answer(token, { choice: 2 })).language).toBe("ar");
  });

  it("sends the chat's one unfinished-booking message to a booking left on the website", async () => {
    const { chatId, token } = await linked();
    await answer(token, { choice: 2 }, { choice: 1 }, { choice: 1 });
    h.advance(11 * 60_000);
    await h.whatsapp.nudge(); await h.whatsapp.drain(); await h.whatsapp.idle();
    await h.whatsapp.nudge(); await h.whatsapp.drain(); await h.whatsapp.idle();
    expect(h.sent.filter(item => item.chatId === chatId && item.text === UNFINISHED_BOOKING_TEXT)).toHaveLength(1);
  });

  it("shows a barber's photo to a client with a link only", async () => {
    const { token } = await linked();
    const photo = await request(h.app).get(`/web-booking/${token}/barbers/${barberId}/photo`);
    expect(photo.status).toBe(200);
    expect(photo.headers["content-type"]).toBe("image/jpeg");
    expect((await request(h.app).get(`/web-booking/${"B".repeat(22)}/barbers/${barberId}/photo`)).status).toBe(404);
    expect((await request(h.app).get(`/web-booking/${token}/barbers/${randomUUID()}/photo`)).status).toBe(404);
  });
});
