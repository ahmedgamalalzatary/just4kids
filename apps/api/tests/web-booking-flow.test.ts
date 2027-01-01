import { describe, expect, it, vi } from "vitest";
import type { WhatsAppFlow, WhatsAppReservation } from "@just4kids/db/schema";
import { advance, applyWeb, render, WEB_LINK, webView } from "../src/modules/whatsapp/flow.js";
import type { FlowContext, Turn, WebInput } from "../src/modules/whatsapp/flow.js";

const lenny = { id: "b1", name: "Lenny", nameAr: "ليني", photo: true };
// 12:00 in Kuwait on 30 October; Lenny is free in the afternoon.
const context: FlowContext = {
  barbers: [lenny, { id: "b2", name: "Heneer" }], areas: [{ id: "a1", name: "Hawally" }, { id: "a2", name: "Salmiya" }], branches: [], now: new Date("2026-10-30T09:00:00.000Z"),
  free: { b1: { "2026-10-30": ["16:00", "17:00", "19:00"], "2026-11-01": ["09:00"] } },
};
const noAi = vi.fn(async () => { throw new Error("the AI must not be called"); });
const address = { block: "3", street: "5", houseNumber: "12", buildingName: null, avenue: null, floor: null, apartment: null };
const booked: WhatsAppReservation = { kind: "booking", id: "r1", reference: "J4K-1", date: "2026-10-31", startTime: "17:00", endTime: "18:00", barber: { name: "Lenny", nameAr: "ليني" } };

async function chat(context: FlowContext, ...inputs: string[]) {
  let state: WhatsAppFlow | null = null, turn: Turn | undefined;
  for (const input of inputs) { turn = await advance(state, input, context, noAi); state = turn.state; }
  return turn!;
}
function web(context: FlowContext, ...inputs: WebInput[]) {
  let state: WhatsAppFlow | null = null, turn = applyWeb(null, null, context);
  for (const input of inputs) { state = turn.state; turn = applyWeb(state, input, context); }
  return turn;
}

describe("Website booking on the WhatsApp flow", () => {
  it("adds the website link to the first message only when the website is on", () => {
    const first = render({ step: "language", language: null }, { ...context, webLink: true });
    expect(first).toBe(`هلا فيك نورتنا ✨\nمعاك يوسف، مساعدك من Just4Kids، وأنا وياك خطوة بخطوة لين نخلص الحجز 💛\n\nتبي تكمل الحجز شلون؟\n\nمن الموقع، اضغط هني:\n${WEB_LINK}\n\nأو نكمل هني بالواتساب، بس اختر اللغة اللي تبيها:\n\n1. English\n2. العربية\n\nبانتظار اختيارك 😊`);
    expect(render({ step: "language", language: null }, context)).not.toContain(WEB_LINK);
    // Going back to the language list later in the chat is not the first message.
    expect(render({ step: "language", language: "ar" }, { ...context, webLink: true })).not.toContain(WEB_LINK);
  });

  it("starts at the language list", () => {
    const view = webView(applyWeb(null, null, context), context);
    expect(view).toMatchObject({ step: "language", finished: false, options: [{ choice: 1, label: "English" }, { choice: 2, label: "العربية" }] });
    expect(view.message).toBe("هلا فيك نورتنا ✨\nمعاك يوسف، مساعدك من Just4Kids، وأنا وياك خطوة بخطوة لين نخلص الحجز 💛\n\nاختر اللغة اللي تبيها:");
  });

  it("books exactly what the chat books for the same choices", async () => {
    const byChat = await chat(context, "hi", "1", "1", "1", "2", "1", "1", "1", "1", "Hawally", "block 3 street 5 house 12", "1", "1");
    const byWeb = web(context, { choice: 1 }, { choice: 1 }, { choice: 1 }, { count: 2 }, { choice: 1 }, { choice: 1 }, { choice: 1 }, { choice: 1 }, { area: "Hawally" }, { address, mapsUrl: null }, { choice: 1 }, { choice: 1 });
    expect(byChat.staff?.type).toBe("new_request");
    expect(byWeb.staff).toEqual(byChat.staff);
    expect(byWeb.reply).toBe(byChat.reply);
    expect(webView(byWeb, context)).toMatchObject({ finished: true, options: [], message: "✅ Your request was sent to our team. They will contact you to confirm." });
  });

  it("shows the bot's text without the numbered list, and each option with its number and value", () => {
    const days = applyWeb({ step: "extra", language: "en", who: "boy", children: 1 }, { choice: 1 }, context);
    const view = webView(days, context);
    expect(view.message).toBe("📅 Preferred date:");
    expect(view.options).toEqual([
      { choice: 1, label: "Fri 30 Oct", value: "2026-10-30" },
      { choice: 2, label: "Sun 1 Nov", value: "2026-11-01" },
      { choice: 3, label: "Back to the previous step", back: true },
    ]);
    const times = webView(applyWeb(days.state, { choice: 1 }, context), context);
    expect(times.options.map(option => option.value)).toEqual(["16:00", "17:00", "19:00", undefined]);
  });

  it("names the barber of each barber option, with whether they have a photo", () => {
    const suggest = applyWeb({ step: "address", language: "en", who: "boy", children: 1, date: "2026-10-30", startTime: "16:00", endTime: "17:00", extra: null, visitType: "home", area: context.areas[0]! }, { address, mapsUrl: null }, context);
    const view = webView(suggest, context);
    expect(view.step).toBe("suggest");
    expect(view.message).toBe("💈 We suggest *Lenny* for your visit.");
    expect(view.options[0]).toEqual({ choice: 1, label: "OK, book with Lenny", barber: { id: "b1", name: "Lenny", photo: true } });
    expect(view.options.at(-1)).toMatchObject({ back: true });
  });

  it("lists the areas at the area step, and refuses one that is not in the list as the chat does", () => {
    const atArea: WhatsAppFlow = { step: "area", language: "en", who: "boy", children: 1, date: "2026-10-30", startTime: "16:00", endTime: "17:00", extra: null, visitType: "home" };
    expect(webView({ state: atArea, reply: "" }, context).areas).toEqual(["Hawally", "Salmiya"]);
    const wrong = applyWeb(atArea, { area: "Nowhere" }, context);
    expect(wrong.state.step).toBe("area");
    expect(webView(wrong, context).message).toBe("⚠️ We could not find that area in Kuwait. Please send the area name again.\n\n📍 Which area in Kuwait?");
  });

  it("asks for the missing address parts and refuses a link that is not Google Maps, as the chat does", () => {
    const atAddress: WhatsAppFlow = { step: "address", language: "en", who: "boy", children: 1, date: "2026-10-30", startTime: "16:00", endTime: "17:00", extra: null, visitType: "home", area: context.areas[0]! };
    expect(applyWeb(atAddress, { address: { block: "3" }, mapsUrl: null }, context).reply).toBe("📍 Please send the missing address details: street, house or building.");
    expect(applyWeb(atAddress, { address, mapsUrl: "https://example.com/x" }, context).reply).toContain("⚠️ That is not a Google Maps link.");
  });

  describe("the optional 2nd mobile number", () => {
    const atAddress: WhatsAppFlow = { step: "address", language: "en", who: "boy", children: 1, date: "2026-10-30", startTime: "16:00", endTime: "17:00", extra: null, visitType: "home", area: context.areas[0]! };
    const toSent = (turn: Turn) => applyWeb(applyWeb(turn.state, { choice: 1 }, context).state, { choice: 1 }, context);

    it("asks for it on the home and hospital forms of a booking, not on an address change", () => {
      expect(webView({ state: atAddress, reply: "" }, context)).toMatchObject({ address: "home", secondPhone: true });
      expect(webView({ state: { ...atAddress, visitType: "hospital" }, reply: "" }, context)).toMatchObject({ address: "hospital", secondPhone: true });
      expect(webView({ state: { ...atAddress, addressChange: true }, reply: "" }, context).secondPhone).toBeUndefined();
    });

    it("keeps it with the booking, shows it on the summary, and sends it to staff", () => {
      const suggested = applyWeb(atAddress, { address, mapsUrl: null, secondPhone: " +965 9999-8888 " }, context);
      expect(suggested.state).toMatchObject({ step: "suggest", secondPhone: "+96599998888" });
      const confirm = applyWeb(suggested.state, { choice: 1 }, context);
      expect(confirm.reply).toContain("📱 2nd mobile: +96599998888");
      expect(applyWeb(confirm.state, { choice: 1 }, context).staff).toMatchObject({ type: "new_request", details: { secondPhone: "+96599998888" } });
      const hospital = applyWeb({ ...atAddress, visitType: "hospital" }, { address: { wing: "A", floor: "2", room: "12" }, mapsUrl: null, secondPhone: "٥٠٠٠٠٠٠٠" }, context);
      expect(toSent(hospital).staff).toMatchObject({ details: { visitType: "hospital", secondPhone: "50000000" } });
    });

    it("leaves it out when empty, or when the client clears it", () => {
      const none = applyWeb(atAddress, { address, mapsUrl: null, secondPhone: "  " }, context);
      expect(none.state.secondPhone).toBeUndefined();
      expect(toSent(none).staff).not.toHaveProperty("details.secondPhone");
      const cleared = applyWeb({ ...atAddress, secondPhone: "50000000" }, { address, mapsUrl: null }, context);
      expect(cleared.state.secondPhone).toBeUndefined();
    });

    it("refuses a number that is not 7 to 15 digits, at the address step", () => {
      const wrong = applyWeb(atAddress, { address, mapsUrl: null, secondPhone: "call me" }, context);
      expect(wrong.state.step).toBe("address");
      expect(wrong.reply).toMatch(/^⚠️ Please write the 2nd mobile number in digits, for example 50000000\./);
      expect(applyWeb({ ...atAddress, language: "ar" }, { address, mapsUrl: null, secondPhone: "12" }, context).reply).toMatch(/^⚠️ اكتب رقم الجوال الثاني بالأرقام، مثلاً: 50000000\./);
    });
  });

  it("cancels and changes the address of a reservation exactly as the chat does", async () => {
    const withBooking: FlowContext = { ...context, reservations: [booked] };
    const cancelByChat = await chat(withBooking, "hi", "1", "4", "1");
    const cancelByWeb = web(withBooking, { choice: 1 }, { choice: 4 }, { choice: 1 });
    expect(cancelByWeb.staff).toEqual(cancelByChat.staff);
    expect(cancelByWeb.staff).toMatchObject({ type: "cancel", reservation: booked });

    const verify = web(withBooking, { choice: 1 }, { choice: 5 });
    expect(webView(verify, withBooking).options.map(option => option.label)).toEqual(["Confirm ✅", "Change address", "Cancel the reservation ❌", "Back to the previous step"]);
    const changeByChat = await chat(withBooking, "hi", "1", "5", "2", "Salmiya", "block 3 street 5 house 12", "1");
    const changeByWeb = web(withBooking, { choice: 1 }, { choice: 5 }, { choice: 2 }, { area: "Salmiya" }, { address, mapsUrl: null }, { choice: 1 });
    expect(changeByWeb.staff).toEqual(changeByChat.staff);
    expect(changeByWeb.staff).toMatchObject({ type: "address_change", area: { name: "Salmiya" } });
  });

  it("refuses a new booking while one is upcoming, with the chat's message", () => {
    const turn = web({ ...context, reservations: [booked] }, { choice: 2 }, { choice: 1 });
    expect(turn.state.step).toBe("menu");
    expect(webView(turn, context).message).toContain("⚠️ عندك حجز جاي، عشان جذي ما تقدر تحجز موعد جديد.");
  });

  it("goes back to the main menu on request, as the word menu does in the chat", () => {
    const turn = applyWeb({ step: "date", language: "en", who: "boy", children: 1, extra: null }, { menu: true }, context);
    expect(turn.state).toEqual({ step: "menu", language: "en" });
  });

  it("answers input that does not fit the step with the chat's invalid message", () => {
    const turn = applyWeb({ step: "who", language: "en" }, { count: 3 }, context);
    expect(turn.state.step).toBe("who");
    expect(turn.reply).toMatch(/^⚠️ Please send one of the numbers above\./);
    expect(applyWeb({ step: "who", language: "en" }, { choice: 99 }, context).reply).toMatch(/^⚠️ Please send one of the numbers above\./);
  });
});
