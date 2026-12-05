import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SettingsPage from "@/app/(app)/settings/page";
import { sessionKey } from "@/lib/api/session";

function mount(initial: number | null) {
  let settings = { lateCancellationHours: initial };
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/settings" && init?.method === "PUT") {
      settings = JSON.parse(String(init.body));
      return new Response(JSON.stringify(settings));
    }
    if (url === "/api/settings") return new Response(JSON.stringify(settings));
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
  await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await waitFor(() => expect(saved(fetch)).toEqual([{ lateCancellationHours: 3 }]));
});

it("saves an empty field as empty, so every cancellation is automatic", async () => {
  const fetch = mount(6);
  const input = await screen.findByLabelText(/Late cancellation hours/);
  await waitFor(() => expect(input).toHaveValue(6));
  await userEvent.clear(input);
  await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await waitFor(() => expect(saved(fetch)).toEqual([{ lateCancellationHours: null }]));
});

it("refuses hours that are not a whole number from 1 to 168", async () => {
  const fetch = mount(null);
  const input = await screen.findByLabelText(/Late cancellation hours/);
  await userEvent.type(input, "200");
  await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
  expect(await screen.findByText("Enter a whole number of hours from 1 to 168, or leave it empty.")).toBeInTheDocument();
  expect(saved(fetch)).toEqual([]);
});
