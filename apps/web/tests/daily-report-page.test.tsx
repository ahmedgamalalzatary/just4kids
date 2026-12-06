import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import DailyReportPage from "@/app/(app)/reports/daily/page";
import { keys } from "@/lib/api/hooks";
import type { Booking } from "@/lib/api/types";
import { sessionKey } from "@/lib/api/session";

const navigation = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/reports/daily",
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => navigation.params,
}));

const adminId = "0a1b2c3d-4e5f-4607-8a9b-0c1d2e3f4a5b";
const lenny = { id: "1b2c3d4e-5f60-4718-9a2b-3c4d5e6f7a8b", displayName: "Lenny" };
const adam = { id: "2c3d4e5f-6071-4829-8b3c-4d5e6f7a8b9c", displayName: "Adam" };

function booking(id: number, employee: typeof lenny, startTime: string, endTime: string, visitStatus: Booking["visitStatus"]): Booking {
  return {
    id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`, reference: `J4K-${id}`, employeeId: employee.id, employee, date: "2026-12-06", startTime, endTime, visitStatus,
    adultCount: 0, childCount: 2, specialChildCount: 0, notes: id === 1 ? "Gate 3" : null, client: { phone: `+9655000000${id}` }, address: { area: "Salmiya" },
  } as Booking;
}

function renderPage(bookings: Booking[]) {
  navigation.params = new URLSearchParams({ from: "2026-12-06" });
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(sessionKey, { account: { id: adminId, phone: "+96550000000", role: "admin" }, expiresAt: "2026-12-07T00:00:00.000Z", csrfToken: "a".repeat(64) });
  client.setQueryData([...keys.bookings, "list", "daily-report", "2026-12-06", "all"], bookings);
  render(<QueryClientProvider client={client}><DailyReportPage /></QueryClientProvider>);
}

describe("daily barber report page", () => {
  it("shows each barber's reservations of the day, with the day's totals", () => {
    renderPage([booking(1, lenny, "10:00", "11:00", "completed"), booking(2, lenny, "12:00", "13:00", "cancelled"), booking(3, adam, "09:00", "10:00", "booked")]);
    expect(screen.getByText(/Sunday.*6 December 2026|Sunday.*December 6, 2026/)).toBeInTheDocument();
    expect(screen.getByText("All barbers")).toBeInTheDocument();
    const lennyCard = screen.getByText("Lenny").closest("[data-slot=card]") as HTMLElement;
    expect(within(lennyCard).getAllByRole("row")).toHaveLength(3);
    expect(within(lennyCard).getByRole("link", { name: "J4K-1" })).toHaveAttribute("href", "/bookings/00000000-0000-4000-8000-000000000001");
    expect(within(lennyCard).getByText("Gate 3")).toBeInTheDocument();
    expect(within(lennyCard).getByText("1 Completed, 1 Cancelled")).toBeInTheDocument();
  });

  it("says so when the day has no reservations", () => {
    renderPage([]);
    expect(screen.getByText("No reservations on this day")).toBeInTheDocument();
  });
});
