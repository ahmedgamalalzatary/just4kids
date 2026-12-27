import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { WebBookingView } from "@just4kids/contracts";
import { WebBookingScreen } from "@/components/web-booking";

const token = "abcdefghijklmnopqrstuv";
const menu: WebBookingView = {
  step: "menu", language: "en", message: "✂️ *J4Kids Salon* — how can we help?", finished: false,
  options: [
    { choice: 1, label: "Book an appointment" }, { choice: 2, label: "Home service price list" }, { choice: 3, label: "Salon service" },
    { choice: 4, label: "Cancel a reservation" }, { choice: 5, label: "Check my reservation" }, { choice: 6, label: "Back to the previous step", back: true },
  ],
};

/** Shows the first screen, then answers each post with the next screen in order; returns what was posted. */
function mount(first: WebBookingView | { status: number; code: string }, ...next: WebBookingView[]) {
  const posted: unknown[] = [];
  let gets = 0;
  // jsdom has no scrolling; each new screen scrolls to the top.
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    expect(String(url)).toBe(`/api/web-booking/${token}`);
    if (init?.method === "POST") {
      posted.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ view: next.shift() }), { status: 200 });
    }
    gets++;
    if ("code" in first) return new Response(JSON.stringify({ error: { code: first.code, message: "This link has expired" } }), { status: first.status });
    return new Response(JSON.stringify({ view: gets > 1 && next.length ? next.shift() : first }), { status: 200 });
  });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><WebBookingScreen token={token} /></QueryClientProvider>);
  return posted;
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("shows the bot's text with its bold words, and its options as buttons that answer with their number", async () => {
  const posted = mount(menu, { ...menu, step: "who", message: "👶 Who is this for?", options: [{ choice: 1, label: "Boy" }] });
  expect(await screen.findByText("J4Kids Salon")).toContainHTML("<strong>J4Kids Salon</strong>");
  await userEvent.click(screen.getByRole("button", { name: "Book an appointment" }));
  expect(posted).toEqual([{ choice: 1 }]);
  expect(await screen.findByText("👶 Who is this for?")).toBeInTheDocument();
});

it("leaves the price list and salon service to WhatsApp, and shows the way back as a back button", async () => {
  const posted = mount(menu, { ...menu, step: "language", language: null, message: "Select your language", options: [] });
  await screen.findByRole("button", { name: "Book an appointment" });
  expect(screen.queryByRole("button", { name: "Home service price list" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Salon service" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Cancel a reservation" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(posted).toEqual([{ choice: 6 }]);
});

it("asks for a number of kids with a counter", async () => {
  const posted = mount({ step: "children", language: "en", message: "🔢 How many kids?", options: [], finished: false }, menu);
  await userEvent.click(await screen.findByRole("button", { name: "More" }));
  await userEvent.click(screen.getByRole("button", { name: "More" }));
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(posted).toEqual([{ count: 3 }]);
});

it("finds the area by part of its name and answers with the whole name", async () => {
  const posted = mount({ step: "area", language: "en", message: "📍 Which area in Kuwait?", options: [], finished: false, areas: ["Hawally", "Salmiya", "Salwa"] }, menu);
  await userEvent.type(await screen.findByRole("searchbox", { name: "Search for your area" }), "sal");
  expect(screen.queryByRole("button", { name: "Hawally" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Salwa" }));
  expect(posted).toEqual([{ area: "Salwa" }]);
});

it("sends the written address with the optional Google Maps link", async () => {
  const posted = mount({ step: "address", language: "en", message: "📍 Please write your address", options: [], finished: false, address: "home" }, menu);
  await userEvent.type(await screen.findByLabelText("Block"), "3");
  await userEvent.type(screen.getByLabelText("Street"), "5");
  await userEvent.type(screen.getByLabelText(/^House/), "12");
  await userEvent.type(screen.getByLabelText(/^Google Maps link/), "https://maps.app.goo.gl/x");
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(posted).toEqual([{ address: { block: "3", street: "5", houseNumber: "12", buildingName: null, avenue: null, floor: null, apartment: null, gate: null, blueNumber: null }, mapsUrl: "https://maps.app.goo.gl/x" }]);
  // An address change has no 2nd mobile number.
  expect(screen.queryByLabelText(/^2nd mobile number/)).not.toBeInTheDocument();
});

it("asks a booking for an optional 2nd mobile number, on the hospital form too", async () => {
  const posted = mount({ step: "address", language: "en", message: "📍 Please write the hospital location", options: [], finished: false, address: "hospital", secondPhone: true }, menu);
  await userEvent.type(await screen.findByLabelText("Wing"), "A");
  await userEvent.type(screen.getByLabelText("Floor"), "2");
  await userEvent.type(screen.getByLabelText("Room"), "12");
  expect(screen.getByLabelText(/^2nd mobile number/)).not.toBeRequired();
  await userEvent.type(screen.getByLabelText(/^2nd mobile number/), "50000000");
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(posted).toEqual([{ address: { wing: "A", floor: "2", room: "12" }, mapsUrl: null, secondPhone: "50000000" }]);
});

it("keeps what was typed when the bot asks again for a missing address part", async () => {
  const address: WebBookingView = { step: "address", language: "en", message: "📍 Please write your address", options: [], finished: false, address: "home" };
  const posted = mount(address, { ...address, message: "📍 Please send the missing address details: house or building." });
  await userEvent.type(await screen.findByLabelText("Block"), "3");
  await userEvent.type(screen.getByLabelText("Street"), "5");
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("📍 Please send the missing address details: house or building.")).toBeInTheDocument();
  expect(screen.getByLabelText("Block")).toHaveValue("3");
  expect(screen.getByLabelText("Street")).toHaveValue("5");
  expect(posted).toHaveLength(1);
});

it("shows the bot's final reply, and starts again from the beginning", async () => {
  mount({ step: "menu", language: null, message: "✅ Your request was sent to our team.", options: [], finished: true }, { ...menu, step: "language", message: "Select your language" });
  expect(await screen.findByText("✅ Your request was sent to our team.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "العودة للبداية" }));
  expect(await screen.findByText("Select your language")).toBeInTheDocument();
});

it("tells the client in both languages when the link has expired", async () => {
  mount({ status: 404, code: "LINK_EXPIRED" });
  await waitFor(() => expect(screen.getByText("This link has expired. Send us a message on WhatsApp for a new link.")).toBeInTheDocument());
  expect(screen.getByText("انتهت صلاحية هذا الرابط. أرسل لنا رسالة على واتساب لتحصل على رابط جديد.")).toBeInTheDocument();
});
