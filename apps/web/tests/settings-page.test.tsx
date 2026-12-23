import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SettingsPage from "@/app/(app)/settings/page";
import { sessionKey } from "@/lib/api/session";

const startRows = [{ children: 1, minutes: 60, autoApprove: false, extraMinutes: null }, { children: 2, minutes: 120, autoApprove: false, extraMinutes: 30 }];
function mount(initial: number | null) {
  let holidays: { date: string; messageAr: string; messageEn: string | null }[] = [{ date: "2099-01-01", messageAr: "عطلة رأس السنة", messageEn: "Closed for the new year" }];
  let settings: Record<string, unknown> = { lateCancellationHours: initial, defaultVisitMinutes: 60, extraServiceMinutes: 60, extraServiceBarberId: null, visitLengths: startRows };
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/settings" && init?.method === "PUT") {
      settings = { ...settings, ...JSON.parse(String(init.body)) };
      return new Response(JSON.stringify(settings));
    }
    if (url === "/api/settings") return new Response(JSON.stringify(settings));
    if (url === "/api/employees") return new Response(JSON.stringify({ employees: [] }));
    if (url === "/api/holidays" && init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      const added = { date: body.date, messageAr: body.messageAr, messageEn: body.messageEn || null };
      holidays = [...holidays, added].sort((a, b) => a.date.localeCompare(b.date));
      return new Response(JSON.stringify(added), { status: 201 });
    }
    if (url.startsWith("/api/holidays/") && init?.method === "DELETE") {
      holidays = holidays.filter(holiday => holiday.date !== url.slice("/api/holidays/".length));
      return new Response(null, { status: 204 });
    }
    if (url === "/api/holidays") return new Response(JSON.stringify({ holidays }));
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetch);
  const queries = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false }, mutations: { retry: false } } });
  queries.setQueryData(sessionKey, { account: { id: "11111111-1111-4111-8111-111111111111", phone: "+96550000000", role: "admin" }, csrfToken: "csrf", expiresAt: "2099-01-01T00:00:00.000Z" });
  render(<QueryClientProvider client={queries}><SettingsPage /></QueryClientProvider>);
  return fetch;
}
const saved = (fetch: ReturnType<typeof mount>) => fetch.mock.calls.filter(([url, init]) => String(url) === "/api/settings" && init?.method === "PUT").map(([, init]) => JSON.parse(String(init?.body)));
afterEach(() => vi.unstubAllGlobals());

it("shows the saved late cancellation hours and saves a new value", async () => {
  const fetch = mount(6);
  const input = await screen.findByLabelText(/Late cancellation hours/);
  await waitFor(() => expect(input).toHaveValue(6));
  await userEvent.clear(input);
  await userEvent.type(input, "3");
  await userEvent.click(screen.getByRole("button", { name: "Save cancellation setting" }));
  await waitFor(() => expect(saved(fetch)).toEqual([{ lateCancellationHours: 3 }]));
});

it("saves an empty field as empty, so every cancellation is automatic", async () => {
  const fetch = mount(6);
  const input = await screen.findByLabelText(/Late cancellation hours/);
  await waitFor(() => expect(input).toHaveValue(6));
  await userEvent.clear(input);
  await userEvent.click(screen.getByRole("button", { name: "Save cancellation setting" }));
  await waitFor(() => expect(saved(fetch)).toEqual([{ lateCancellationHours: null }]));
});

it("refuses hours that are not a whole number from 1 to 168", async () => {
  const fetch = mount(null);
  const input = await screen.findByLabelText(/Late cancellation hours/);
  await userEvent.type(input, "200");
  await userEvent.click(screen.getByRole("button", { name: "Save cancellation setting" }));
  expect(await screen.findByText("Enter a whole number of hours from 1 to 168, or leave it empty.")).toBeInTheDocument();
  expect(saved(fetch)).toEqual([]);
});

it("edits the visit length table, the other-counts length and the extra service, and saves them together", async () => {
  const fetch = mount(null);
  const table = within(await screen.findByRole("table", { name: "Visit length by number of children" }));
  expect(table.getAllByRole("row")).toHaveLength(3);
  // Lengths are typed in minutes. Change 1 child to 45 minutes and auto-approve it.
  expect(table.getByLabelText("Minutes for 2 children")).toHaveValue(120);
  await userEvent.clear(table.getByLabelText("Minutes for 1 children"));
  await userEvent.type(table.getByLabelText("Minutes for 1 children"), "45");
  await userEvent.click(table.getByRole("checkbox", { name: "Auto-approve 1 children" }));
  // The extra service for 1 child is typed in minutes; an empty one uses the single value below.
  expect(table.getByLabelText("Extra service minutes for 1 children")).toHaveValue(null);
  expect(table.getByLabelText("Extra service minutes for 2 children")).toHaveValue(30);
  await userEvent.type(table.getByLabelText("Extra service minutes for 1 children"), "72");
  // Add a row for 4 children with 185 minutes, then remove the 2 children row.
  await userEvent.click(screen.getByRole("button", { name: "Add row" }));
  const added = table.getAllByLabelText(/^Number of children/).at(-1)!;
  await userEvent.clear(added);
  await userEvent.type(added, "4");
  const addedMinutes = table.getAllByLabelText(/^Minutes for/).at(-1)!;
  await userEvent.clear(addedMinutes);
  await userEvent.type(addedMinutes, "185");
  await userEvent.click(table.getByRole("button", { name: "Remove 2 children" }));
  await userEvent.clear(screen.getByLabelText("Other numbers of children (minutes)"));
  await userEvent.type(screen.getByLabelText("Other numbers of children (minutes)"), "20");
  await userEvent.clear(screen.getByLabelText("Extra service adds (minutes)"));
  await userEvent.type(screen.getByLabelText("Extra service adds (minutes)"), "0");
  await userEvent.click(screen.getByRole("button", { name: "Save visit lengths" }));
  await waitFor(() => expect(saved(fetch)).toEqual([{
    defaultVisitMinutes: 20, extraServiceMinutes: 0,
    visitLengths: [{ children: 1, minutes: 45, autoApprove: true, extraMinutes: 72 }, { children: 4, minutes: 185, autoApprove: false, extraMinutes: null }],
  }]));
});

it("refuses minutes that are not whole or out of range", async () => {
  const fetch = mount(null);
  const table = within(await screen.findByRole("table", { name: "Visit length by number of children" }));
  for (const [label, value] of [["Minutes for 1 children", "0"], ["Minutes for 1 children", "481"], ["Minutes for 1 children", "45.5"], ["Extra service minutes for 2 children", "241"]] as const) {
    await userEvent.clear(table.getByLabelText(label));
    if (value) await userEvent.type(table.getByLabelText(label), value);
    await userEvent.click(screen.getByRole("button", { name: "Save visit lengths" }));
    expect(await screen.findByText("Visit lengths must be whole minutes from 1 to 480, and the extra service from 0 to 240.")).toBeInTheDocument();
  }
  await userEvent.clear(table.getByLabelText("Minutes for 1 children"));
  await userEvent.type(table.getByLabelText("Minutes for 1 children"), "60");
  await userEvent.clear(screen.getByLabelText("Extra service adds (minutes)"));
  await userEvent.type(screen.getByLabelText("Extra service adds (minutes)"), "241");
  await userEvent.click(screen.getByRole("button", { name: "Save visit lengths" }));
  expect(await screen.findByText("Visit lengths must be whole minutes from 1 to 480, and the extra service from 0 to 240.")).toBeInTheDocument();
  expect(saved(fetch)).toEqual([]);
});

it("refuses two rows for the same number of children", async () => {
  const fetch = mount(null);
  await screen.findByRole("table", { name: "Visit length by number of children" });
  await userEvent.click(screen.getByRole("button", { name: "Add row" }));
  const added = screen.getAllByLabelText(/^Number of children/).at(-1)!;
  await userEvent.clear(added);
  await userEvent.type(added, "1");
  await userEvent.click(screen.getByRole("button", { name: "Save visit lengths" }));
  expect(await screen.findByText("Each number of children can have one row only, from 0 to 20.")).toBeInTheDocument();
  expect(saved(fetch)).toEqual([]);
});

const holidayCalls = (fetch: ReturnType<typeof mount>) => fetch.mock.calls.filter(([url, init]) => String(url).startsWith("/api/holidays") && init?.method && init.method !== "GET").map(([url, init]) => [init!.method, String(url), init!.body ? JSON.parse(String(init!.body)) : null]);

it("lists the holidays and adds one with its Arabic and English messages", async () => {
  const fetch = mount(null);
  const table = within(await screen.findByRole("table", { name: "Holidays" }));
  expect(await table.findByText("عطلة رأس السنة")).toBeInTheDocument();
  expect(table.getByText("Closed for the new year")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Holiday date"), { target: { value: "2099-12-25" } });
  await userEvent.type(screen.getByLabelText("Message in Arabic"), "عيد ميلاد مجيد، اليوم عطلة");
  await userEvent.type(screen.getByLabelText(/^Message in English/), "Merry Christmas! Today is a holiday, please try another day.");
  await userEvent.click(screen.getByRole("button", { name: "Add holiday" }));
  await waitFor(() => expect(holidayCalls(fetch)).toEqual([["POST", "/api/holidays", { date: "2099-12-25", messageAr: "عيد ميلاد مجيد، اليوم عطلة", messageEn: "Merry Christmas! Today is a holiday, please try another day." }]]));
  expect(await table.findByText("عيد ميلاد مجيد، اليوم عطلة")).toBeInTheDocument();
  // The form is cleared for the next one.
  expect(screen.getByLabelText("Message in Arabic")).toHaveValue("");
});

it("sends an empty English message as none", async () => {
  const fetch = mount(null);
  await screen.findByRole("table", { name: "Holidays" });
  fireEvent.change(screen.getByLabelText("Holiday date"), { target: { value: "2099-12-25" } });
  await userEvent.type(screen.getByLabelText("Message in Arabic"), "عطلة");
  await userEvent.click(screen.getByRole("button", { name: "Add holiday" }));
  await waitFor(() => expect(holidayCalls(fetch)).toEqual([["POST", "/api/holidays", { date: "2099-12-25", messageAr: "عطلة", messageEn: null }]]));
});

it("asks for the day and the Arabic message before adding a holiday", async () => {
  const fetch = mount(null);
  await screen.findByRole("table", { name: "Holidays" });
  await userEvent.click(screen.getByRole("button", { name: "Add holiday" }));
  expect(await screen.findByText("Choose the day and write the Arabic message.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Holiday date"), { target: { value: "2099-12-25" } });
  await userEvent.type(screen.getByLabelText("Message in Arabic"), "   ");
  await userEvent.click(screen.getByRole("button", { name: "Add holiday" }));
  expect(screen.getByText("Choose the day and write the Arabic message.")).toBeInTheDocument();
  expect(holidayCalls(fetch)).toEqual([]);
});

it("removes a holiday", async () => {
  const fetch = mount(null);
  const table = within(await screen.findByRole("table", { name: "Holidays" }));
  await userEvent.click(await table.findByRole("button", { name: "Remove holiday 2099-01-01" }));
  await waitFor(() => expect(holidayCalls(fetch)).toEqual([["DELETE", "/api/holidays/2099-01-01", null]]));
  expect(await screen.findByText("No holidays coming up.")).toBeInTheDocument();
});
