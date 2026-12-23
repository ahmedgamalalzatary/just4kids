import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TravelChip, TravelWarning } from "@/components/travel";
import { sessionKey } from "@/lib/api/session";

afterEach(() => vi.unstubAllGlobals());

it("shows a reservation's travel before it, and warns when it runs into the visit before", () => {
  const { rerender, container } = render(<TravelChip travel={{ minutes: 90, from: "10:30", clash: false }} />);
  expect(screen.getByText("Travel 1 h 30 min · from 10:30")).toBeInTheDocument();
  expect(screen.queryByText(/overlaps/)).not.toBeInTheDocument();
  rerender(<TravelChip travel={{ minutes: 120, from: "11:00", clash: true }} />);
  expect(screen.getByText("Travel 2 h · from 11:00")).toBeInTheDocument();
  expect(screen.getByText("Travel overlaps the visit before")).toBeInTheDocument();
  rerender(<TravelChip travel={{ minutes: 45, from: "11:15", clash: true }} />);
  expect(screen.getByText("Travel 45 min · from 11:15")).toBeInTheDocument();
  expect(screen.getByText("Travel overlaps the visit before")).toBeInTheDocument();
  rerender(<TravelChip travel={{ minutes: 0, from: "12:00", clash: false }} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<TravelChip travel={undefined} />);
  expect(container).toBeEmptyDOMElement();
});

function mountWarning(answer: { fits: boolean; minutes: number }) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(answer)));
  vi.stubGlobal("fetch", fetch);
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(sessionKey, { account: { id: "11111111-1111-4111-8111-111111111111", phone: "+96550000000", role: "admin" }, csrfToken: "csrf", expiresAt: "2099-01-01T00:00:00.000Z" });
  const visit = { employeeId: "22222222-2222-4222-8222-222222222222", date: "2099-01-01", startTime: "13:00", endTime: "14:00", area: "Fintas", bookingId: "33333333-3333-4333-8333-333333333333" };
  const view = render(<QueryClientProvider client={queries}><TravelWarning visit={visit} /></QueryClientProvider>);
  return { fetch, view };
}

it("warns before saving a visit whose travel does not fit, and still allows saving", async () => {
  const { fetch } = mountWarning({ fits: false, minutes: 120 });
  expect(await screen.findByText("Travel does not fit: this visit needs 2 h of travel from the barber's visit before it, or leaves too little before the next one. You can still save it.")).toBeInTheDocument();
  expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe("/api/bookings/travel-check?employeeId=22222222-2222-4222-8222-222222222222&date=2099-01-01&startTime=13%3A00&endTime=14%3A00&area=Fintas&bookingId=33333333-3333-4333-8333-333333333333");
});

it("says nothing when the travel fits", async () => {
  const { fetch, view } = mountWarning({ fits: true, minutes: 60 });
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(view.container).toBeEmptyDOMElement();
});
