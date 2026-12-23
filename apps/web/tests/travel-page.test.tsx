import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import TravelPage from "@/app/(app)/travel/page";
import { sessionKey } from "@/lib/api/session";

const C = "a1000000-0000-4000-8000-000000000001", J = "a1000000-0000-4000-8000-000000000006";
const A1 = "11111111-1111-4111-8111-111111111111", A2 = "22222222-2222-4222-8222-222222222222";
const B1 = "33333333-3333-4333-8333-333333333333", K1 = "44444444-4444-4444-8444-444444444444";
const start = {
  governorates: [{ id: C, name: "Capital" }, { id: J, name: "Jahra" }],
  governorateTimes: [{ a: C, b: J, minutes: 60 }],
  areaTimes: [],
  areas: [{ id: A1, name: "Doha", enabled: true, governorateId: C }, { id: A2, name: "Naseem", enabled: true, governorateId: null }],
  branches: [{ id: B1, name: "Fahahel salon", governorateId: null }],
  barbers: [{ id: K1, name: "Lenny", areaId: null, branchId: null }],
};
function mount() {
  let travel = structuredClone(start);
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input), body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (url === "/api/travel" && init?.method === "PUT") return new Response(JSON.stringify(travel));
    if (url === "/api/travel/governorates" && init?.method === "POST") {
      const created = { id: "55555555-5555-4555-8555-555555555555", name: body.name };
      travel = { ...travel, governorates: [...travel.governorates, created] };
      return new Response(JSON.stringify(created), { status: 201 });
    }
    if (url === "/api/travel") return new Response(JSON.stringify(travel));
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetch);
  const queries = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false }, mutations: { retry: false } } });
  queries.setQueryData(sessionKey, { account: { id: K1, phone: "+96550000000", role: "admin" }, csrfToken: "csrf", expiresAt: "2099-01-01T00:00:00.000Z" });
  render(<QueryClientProvider client={queries}><TravelPage /></QueryClientProvider>);
  return fetch;
}
const puts = (fetch: ReturnType<typeof mount>) => fetch.mock.calls.filter(([url, init]) => String(url) === "/api/travel" && init?.method === "PUT").map(([, init]) => JSON.parse(String(init?.body)));
afterEach(() => vi.unstubAllGlobals());

it("keeps the governorate table the same both ways and saves each pair once", async () => {
  const fetch = mount();
  const table = within(await screen.findByRole("table", { name: "Travel between governorates" }));
  // Minutes, typed; empty is no travel.
  expect(table.getByLabelText("Capital to Jahra")).toHaveValue(60);
  expect(table.getByLabelText("Jahra to Capital")).toHaveValue(60);
  await userEvent.clear(table.getByLabelText("Jahra to Capital"));
  await userEvent.type(table.getByLabelText("Jahra to Capital"), "95");
  expect(table.getByLabelText("Capital to Jahra")).toHaveValue(95);
  await userEvent.type(table.getByLabelText("Jahra to Jahra"), "15");
  await userEvent.click(screen.getByRole("button", { name: "Save travel table" }));
  await waitFor(() => expect(puts(fetch)).toEqual([{ governorateTimes: [{ a: C, b: J, minutes: 95 }, { a: J, b: J, minutes: 15 }] }]));
});

it("refuses travel that is not a whole number of minutes from 0 to 480", async () => {
  const fetch = mount();
  const table = within(await screen.findByRole("table", { name: "Travel between governorates" }));
  await userEvent.type(table.getByLabelText("Jahra to Jahra"), "481");
  await userEvent.click(screen.getByRole("button", { name: "Save travel table" }));
  expect(await screen.findByText("Travel must be a whole number of minutes from 0 to 480.")).toBeInTheDocument();
  expect(puts(fetch)).toEqual([]);
});

it("saves only the area governorates that changed", async () => {
  const fetch = mount();
  await userEvent.selectOptions(await screen.findByLabelText("Governorate of Naseem"), J);
  await userEvent.click(screen.getByRole("button", { name: "Save area governorates" }));
  await waitFor(() => expect(puts(fetch)).toEqual([{ areaGovernorates: [{ areaId: A2, governorateId: J }] }]));
});

it("saves branch governorates and a barber's base", async () => {
  const fetch = mount();
  await userEvent.selectOptions(await screen.findByLabelText("Governorate of Fahahel salon"), C);
  await userEvent.click(screen.getByRole("button", { name: "Save branch governorates" }));
  await userEvent.selectOptions(screen.getByLabelText("Base of Lenny"), `branch:${B1}`);
  await userEvent.click(screen.getByRole("button", { name: "Save barber bases" }));
  await waitFor(() => expect(puts(fetch)).toEqual([
    { branchGovernorates: [{ branchId: B1, governorateId: C }] },
    { barberBases: [{ barberId: K1, areaId: null, branchId: B1 }] },
  ]));
});

it("adds an area-to-area override and refuses one from an area to itself", async () => {
  const fetch = mount();
  await userEvent.click(await screen.findByRole("button", { name: "Add override" }));
  await userEvent.selectOptions(screen.getByLabelText("Override 1 first area"), A1);
  await userEvent.selectOptions(screen.getByLabelText("Override 1 second area"), A1);
  await userEvent.click(screen.getByRole("button", { name: "Save area overrides" }));
  expect(await screen.findByText("Each override needs two different areas, once per pair.")).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Override 1 second area"), A2);
  await userEvent.clear(screen.getByLabelText("Override 1 minutes"));
  await userEvent.type(screen.getByLabelText("Override 1 minutes"), "25");
  await userEvent.click(screen.getByRole("button", { name: "Save area overrides" }));
  await waitFor(() => expect(puts(fetch)).toEqual([{ areaTimes: [{ a: A1, b: A2, minutes: 25 }] }]));
});

it("adds a governorate", async () => {
  const fetch = mount();
  await userEvent.type(await screen.findByLabelText("New governorate"), "Wafra");
  await userEvent.click(screen.getByRole("button", { name: "Add governorate" }));
  await waitFor(() => expect(fetch.mock.calls.some(([url, init]) => String(url) === "/api/travel/governorates" && init?.body === JSON.stringify({ name: "Wafra" }))).toBe(true));
  expect(await screen.findByLabelText("Wafra to Capital")).toBeInTheDocument();
});
