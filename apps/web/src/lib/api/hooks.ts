"use client";

import { useEffect } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BarberLocation, BookingWithClientCreate, Holiday, HolidayCreate, HolidaysResponse, SettingsResponse, SettingsUpdate, TravelResponse, TravelUpdate } from "@just4kids/contracts";
import type { ClientLookup } from "./types";
import type {
  AreaCreate, AreaUpdate,
  AddressCreate, AddressUpdate, BookingCreate, BookingEdit, BookingTrackingResponse, BranchCreate, BranchUpdate, ClientCreate, ClientUpdate, EligibilityQuery,
  EmployeeAdminUpdate, EmployeeCreate, SalonEntryCreate, SalonEntryUpdate, BarberCollectionCreate, BarberCollectionUpdate, ScheduleException, TimeBlockCreate, VisitCorrection, VisitTransition, WeeklySchedule,
} from "@just4kids/contracts";
import type { ClientStatusFilter } from "@/lib/clients";
import type { ReportFilters } from "@/lib/reports";
import { ApiError, apiRequest, apiUpload } from "./client";
import { useApiMutation, useSession } from "./session";
import type {
  Area,
  Address, BarberCollection, BarberCollectionEvent, BarberCollectionReport, Booking, BookingMessage, BookingPage, BookingRevision, Branch, Client, ClientReport, ClientStatusEvent, ClientSummary, ComprehensiveReport, Eligibility, Employee, EmployeeReport, HaircutReport, Page, ReservationReport, SalonEntry, SalonEntryEvent, SalonReport, Schedule, TimeBlock, VisitEvent,
} from "./types";

export const keys = {
  areas: ["areas"] as const,
  branches: ["branches"] as const,
  employees: ["employees"] as const,
  employee: (id: string) => ["employees", id] as const,
  myEmployee: ["employees", "me"] as const,
  schedule: (id: string) => ["schedules", id] as const,
  mySchedule: ["schedules", "me"] as const,
  eligible: (query: EligibilityQuery) => ["availability", query] as const,
  clients: ["clients"] as const,
  clientList: (q: string, offset: number) => ["clients", "list", q, offset] as const,
  client: (id: string) => ["clients", id] as const,
  bookings: ["bookings"] as const,
  bookingList: (offset: number) => ["bookings", "list", offset] as const,
  booking: (id: string) => ["bookings", id] as const,
  reports: ["reports"] as const,
  settings: ["settings"] as const,
  travel: ["travel"] as const,
  holidays: ["holidays"] as const,
};

// Travel ---------------------------------------------------------------------

/** Whether a planned visit leaves room for travel in the barber's day; nothing is asked until the visit is complete. */
export function useTravelCheck(visit: { employeeId: string; date: string; startTime: string; endTime: string; area: string; bookingId?: string } | null) {
  return useQuery({
    queryKey: ["bookings", "travel-check", visit],
    queryFn: ({ signal }) => apiRequest<{ fits: boolean; minutes: number }>("/bookings/travel-check", { query: visit!, signal }),
    enabled: Boolean(visit?.area.trim()),
  });
}

export function useTravel() {
  return useQuery({ queryKey: keys.travel, queryFn: ({ signal }) => apiRequest<TravelResponse>("/travel", { signal }) });
}

export function useUpdateTravel() {
  return useApiMutation((input: TravelUpdate, csrfToken) => apiRequest<TravelResponse>("/travel", { method: "PUT", body: input, csrfToken }), { invalidate: () => [keys.travel] });
}

export function useCreateGovernorate() {
  return useApiMutation((input: { name: string }, csrfToken) => apiRequest<{ id: string; name: string }>("/travel/governorates", { method: "POST", body: input, csrfToken }), { invalidate: () => [keys.travel] });
}

export function useRenameGovernorate() {
  return useApiMutation(({ id, name }: { id: string; name: string }, csrfToken) => apiRequest<{ id: string; name: string }>(`/travel/governorates/${id}`, { method: "PATCH", body: { name }, csrfToken }), { invalidate: () => [keys.travel] });
}

export function useDeleteGovernorate() {
  return useApiMutation(({ id }: { id: string }, csrfToken) => apiRequest<void>(`/travel/governorates/${id}`, { method: "DELETE", csrfToken }), { invalidate: () => [keys.travel] });
}

// Settings -------------------------------------------------------------------

export function useSettings() {
  return useQuery({ queryKey: keys.settings, queryFn: ({ signal }) => apiRequest<SettingsResponse>("/settings", { signal }) });
}

export function useUpdateSettings() {
  return useApiMutation((input: SettingsUpdate, csrfToken) => apiRequest<SettingsResponse>("/settings", { method: "PUT", body: input, csrfToken }), { invalidate: () => [keys.settings] });
}

// Holidays -------------------------------------------------------------------

/** Today's and later days the salon is closed, with their WhatsApp messages. */
export function useHolidays() {
  return useQuery({ queryKey: keys.holidays, queryFn: ({ signal }) => apiRequest<HolidaysResponse>("/holidays", { signal }).then(result => result.holidays) });
}

export function useAddHoliday() {
  return useApiMutation((input: HolidayCreate, csrfToken) => apiRequest<Holiday>("/holidays", { method: "POST", body: input, csrfToken }), { invalidate: () => [keys.holidays] });
}

export function useRemoveHoliday() {
  return useApiMutation(({ date }: { date: string }, csrfToken) => apiRequest<void>(`/holidays/${date}`, { method: "DELETE", csrfToken }), { invalidate: () => [keys.holidays] });
}

const PAGE_SIZE = 20;
export { PAGE_SIZE };

// Branches -------------------------------------------------------------------

export function useBranches(enabled = true) {
  return useQuery({ queryKey: keys.branches, queryFn: ({ signal }) => apiRequest<{ branches: Branch[] }>("/branches", { signal }).then(result => result.branches), enabled });
}

export function useCreateBranch() {
  return useApiMutation((input: BranchCreate, csrfToken) => apiRequest<Branch>("/branches", { method: "POST", body: input, csrfToken }), { invalidate: () => [keys.branches] });
}

export function useUpdateBranch() {
  return useApiMutation(({ id, ...input }: BranchUpdate & { id: string }, csrfToken) => apiRequest<Branch>(`/branches/${id}`, { method: "PATCH", body: input, csrfToken }), {
    invalidate: () => [keys.branches, keys.employees, keys.reports],
  });
}

// Employees ------------------------------------------------------------------

export function useEmployees(enabled = true) {
  return useQuery({ queryKey: keys.employees, queryFn: ({ signal }) => apiRequest<{ employees: Employee[] }>("/employees", { signal }).then(result => result.employees), enabled });
}

export function useEmployee(id: string) {
  return useQuery({ queryKey: keys.employee(id), queryFn: ({ signal }) => apiRequest<Employee>(`/employees/${id}`, { signal }) });
}

export function useMyEmployee(enabled = true) {
  return useQuery({ queryKey: keys.myEmployee, queryFn: ({ signal }) => apiRequest<Employee>("/employees/me", { signal }), enabled });
}

export function useCreateEmployee() {
  return useApiMutation((input: EmployeeCreate, csrfToken) => apiRequest<Employee>("/employees", { method: "POST", body: input, csrfToken }), { invalidate: () => [keys.employees] });
}

export function useUpdateEmployee() {
  return useApiMutation(({ id, ...input }: EmployeeAdminUpdate & { id: string }, csrfToken) => apiRequest<Employee>(`/employees/${id}`, { method: "PATCH", body: input, csrfToken }), {
    invalidate: () => [keys.employees, keys.reports],
  });
}

export function useResetEmployeePassword() {
  return useApiMutation(({ id, password }: { id: string; password: string }, csrfToken) => apiRequest<void>(`/employees/${id}/reset-password`, { method: "POST", body: { password }, csrfToken }));
}

export function useUpdateMyName() {
  return useApiMutation((input: { displayName: string }, csrfToken) => apiRequest<Employee>("/employees/me", { method: "PATCH", body: input, csrfToken }), {
    invalidate: () => [keys.myEmployee, keys.reports],
  });
}

export function useUploadEmployeePhoto() {
  return useApiMutation(({ id, file }: { id: string; file: File }, csrfToken) => apiUpload(`/employees/${id}/photo`, file, { method: "PUT", csrfToken }), {
    invalidate: (_output, input) => [keys.employee(input.id), keys.employees, keys.myEmployee],
  });
}

export function useRemoveEmployeePhoto() {
  return useApiMutation(({ id }: { id: string }, csrfToken) => apiUpload(`/employees/${id}/photo`, new Blob(), { method: "DELETE", csrfToken }), {
    invalidate: (_output, input) => [keys.employee(input.id), keys.employees, keys.myEmployee],
  });
}

// Schedules ------------------------------------------------------------------

export function useSchedule(id: string) {
  return useQuery({ queryKey: keys.schedule(id), queryFn: ({ signal }) => apiRequest<Schedule>(`/schedules/${id}`, { signal }) });
}

export function useMySchedule(enabled = true) {
  return useQuery({ queryKey: keys.mySchedule, queryFn: ({ signal }) => apiRequest<Schedule>("/schedules/me", { signal }), enabled });
}

export function useReplaceWeekly() {
  return useApiMutation(({ id, ...input }: WeeklySchedule & { id: string }, csrfToken) => apiRequest<Schedule>(`/schedules/${id}/weekly`, { method: "PUT", body: input, csrfToken }), {
    invalidate: (_output, input) => [keys.schedule(input.id), ["availability"], keys.reports],
  });
}

export function useReplaceException() {
  return useApiMutation(({ id, date, ...input }: ScheduleException & { id: string; date: string }, csrfToken) =>
    apiRequest<Schedule>(`/schedules/${id}/exceptions/${date}`, { method: "PUT", body: input, csrfToken }), {
    invalidate: (_output, input) => [keys.schedule(input.id), ["availability"], keys.reports],
  });
}

export function useDeleteException() {
  return useApiMutation(({ id, date }: { id: string; date: string }, csrfToken) => apiRequest<void>(`/schedules/${id}/exceptions/${date}`, { method: "DELETE", csrfToken }), {
    invalidate: (_output, input) => [keys.schedule(input.id), ["availability"], keys.reports],
  });
}

export function useCreateTimeBlock() {
  return useApiMutation(({ id, ...input }: TimeBlockCreate & { id: string }, csrfToken) =>
    apiRequest<TimeBlock>(`/schedules/${id}/blocks`, { method: "POST", body: input, csrfToken }), {
    invalidate: (_output, input) => [keys.schedule(input.id), keys.mySchedule, ["availability"]],
  });
}

export function useDeleteTimeBlock() {
  return useApiMutation(({ id, blockId }: { id: string; blockId: string }, csrfToken) =>
    apiRequest<void>(`/schedules/${id}/blocks/${blockId}`, { method: "DELETE", csrfToken }), {
    invalidate: (_output, input) => [keys.schedule(input.id), keys.mySchedule, ["availability"]],
  });
}

export function useEligibleBarbers(query: EligibilityQuery | null) {
  return useQuery({
    queryKey: query ? keys.eligible(query) : ["availability", "idle"],
    queryFn: ({ signal }) => apiRequest<Eligibility>("/availability/eligible", { query: query ?? {}, signal }),
    enabled: query !== null,
    staleTime: 0,
  });
}

// Clients --------------------------------------------------------------------

export function useAreas(status: "all" | "active" | "stopped" = "all", enabled = true) {
  return useQuery({ queryKey: [...keys.areas, status], queryFn: ({ signal }) => apiRequest<{ areas: Area[] }>("/areas", { query: { status }, signal }).then(result => result.areas), enabled });
}

export function useCreateArea() {
  return useApiMutation((input: AreaCreate, csrfToken) => apiRequest<Area>("/areas", { method: "POST", body: input, csrfToken }), { invalidate: () => [keys.areas] });
}

export function useUpdateArea() {
  return useApiMutation(({ id, ...input }: AreaUpdate & { id: string }, csrfToken) => apiRequest<Area>(`/areas/${id}`, { method: "PATCH", body: input, csrfToken }), { invalidate: () => [keys.areas] });
}

export function useClients(q: string, offset: number, status: ClientStatusFilter = "all") {
  return useQuery({
    queryKey: [...keys.clientList(q, offset), status],
    queryFn: ({ signal }) => apiRequest<Page<"clients", ClientSummary>>("/clients", { query: { q, limit: PAGE_SIZE, offset, status }, signal }),
    placeholderData: keepPreviousData,
  });
}

export function useSetClientStatus() {
  return useApiMutation(({ id, ...input }: { id: string; enabled: boolean; reason: string }, csrfToken) =>
    apiRequest<Client>(`/clients/${id}/status`, { method: "PATCH", body: input, csrfToken }), {
    invalidate: (_output, input) => [keys.clients, keys.client(input.id)],
  });
}

export function useClientStatusEvents(id: string) {
  return useQuery({
    queryKey: [...keys.client(id), "status-events"],
    queryFn: ({ signal }) => apiRequest<{ events: ClientStatusEvent[] }>(`/clients/${id}/status-events`, { signal }).then(result => result.events),
  });
}

export function useClient(id: string | null) {
  return useQuery({ queryKey: keys.client(id ?? ""), queryFn: ({ signal }) => apiRequest<Client>(`/clients/${id}`, { signal }), enabled: id !== null });
}

export function usePhoneClient(phone: string | null) {
  return useQuery({
    queryKey: [...keys.clients, "lookup", phone], enabled: phone !== null, retry: false,
    queryFn: async ({ signal }) => {
      try { return await apiRequest<ClientLookup>("/clients/lookup", { query: { phone: phone ?? "" }, signal }); }
      catch (error) { if (error instanceof ApiError && error.status === 404 && error.code === "NOT_FOUND") return null; throw error; }
    },
  });
}

export function useCreateClient() {
  return useApiMutation((input: ClientCreate, csrfToken) => apiRequest<Client>("/clients", { method: "POST", body: input, csrfToken }), { invalidate: () => [keys.clients] });
}

export function useUpdateClient() {
  return useApiMutation(({ id, ...input }: ClientUpdate & { id: string }, csrfToken) => apiRequest<Client>(`/clients/${id}`, { method: "PATCH", body: input, csrfToken }), {
    invalidate: () => [keys.clients],
  });
}

export function useAddAddress() {
  return useApiMutation(({ clientId, ...input }: AddressCreate & { clientId: string }, csrfToken) =>
    apiRequest<Address>(`/clients/${clientId}/addresses`, { method: "POST", body: input, csrfToken }), {
    invalidate: (_output, input) => [keys.client(input.clientId), keys.clients],
  });
}

export function useUpdateAddress() {
  return useApiMutation(({ clientId, addressId, ...input }: AddressUpdate & { clientId: string; addressId: string }, csrfToken) =>
    apiRequest<Address>(`/clients/${clientId}/addresses/${addressId}`, { method: "PATCH", body: input, csrfToken }), {
    invalidate: (_output, input) => [keys.client(input.clientId), keys.clients],
  });
}

// Bookings -------------------------------------------------------------------

/** Refresh every cached booking list (home, day and all views) after the assigned barber opens a booking. */
function useSeenListsRefresh(id: string, active: boolean, updatedAt: number) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!active) return;
    void queryClient.invalidateQueries({ queryKey: [...keys.bookings, "list"] });
  }, [id, active, updatedAt, queryClient]);
}

export function useBookings(offset: number) {
  return useQuery({
    queryKey: keys.bookingList(offset),
    queryFn: ({ signal }) => apiRequest<BookingPage>("/bookings", { query: { limit: PAGE_SIZE, offset }, signal }),
    placeholderData: keepPreviousData,
  });
}

export const DAY_LIMIT = 100;

/** One Kuwait day's bookings in start-time order, optionally for one barber (employees always get their own). */
export function useDayBookings(date: string, employeeId?: string | null, enabled = true) {
  const query = { limit: DAY_LIMIT, date, ...(employeeId ? { employeeId } : {}) };
  return useQuery({
    queryKey: [...keys.bookings, "list", "day", date, employeeId ?? "all"],
    queryFn: ({ signal }) => apiRequest<BookingPage>("/bookings", { query, signal }),
    enabled: enabled && Boolean(date),
    placeholderData: keepPreviousData,
  });
}

/** Every booking of one Kuwait day, page by page (employees always get their own). */
async function allDayBookings(date: string, employeeId: string | null, signal: AbortSignal) {
  const bookings: Booking[] = [];
  let total = 0;
  do {
    const page = await apiRequest<Page<"bookings", Booking>>("/bookings", { query: { date, ...(employeeId ? { employeeId } : {}), limit: DAY_LIMIT, offset: bookings.length }, signal });
    total = page.total;
    if (page.bookings.length === 0 && bookings.length < total) throw new Error("Today's visits changed while loading. Try again.");
    bookings.push(...page.bookings);
  } while (bookings.length < total);
  return bookings;
}

/** All rows for a collection's barber/date, including days with more than one page of cancellations. */
export function useCollectionDayBookings(date: string, employeeId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...keys.bookings, "list", "collection", date, employeeId],
    enabled: enabled && Boolean(date) && Boolean(employeeId),
    queryFn: ({ signal }) => allDayBookings(date, employeeId, signal),
    staleTime: 0,
  });
}

/** The daily report: every booking of one day, for all barbers or one. */
export function useDailyReport(date: string, employeeId: string | null) {
  return useQuery({
    queryKey: [...keys.bookings, "list", "daily-report", date, employeeId ?? "all"],
    enabled: Boolean(date),
    queryFn: ({ signal }) => allDayBookings(date, employeeId, signal),
    placeholderData: keepPreviousData,
  });
}

export function useBooking(id: string) {
  const isEmployee = useSession().data?.account.role === "employee";
  const query = useQuery({ queryKey: keys.booking(id), queryFn: ({ signal }) => apiRequest<Booking>(`/bookings/${id}`, { signal }), refetchOnMount: isEmployee ? "always" : true });
  // Opening a booking marks it seen server-side; refresh the cached lists so the barber's dot clears (G14).
  useSeenListsRefresh(id, isEmployee && query.isSuccess && !query.isFetching && Boolean(query.data.seenByBarberAt), query.dataUpdatedAt);
  return query;
}

export function useBookingHistory(id: string) {
  return useQuery({ queryKey: [...keys.booking(id), "history"], queryFn: ({ signal }) => apiRequest<{ events: VisitEvent[]; messages: BookingMessage[] }>(`/bookings/${id}/history`, { signal }) });
}

export function useBookingRevisions(id: string) {
  return useQuery({ queryKey: [...keys.booking(id), "revisions"], queryFn: ({ signal }) => apiRequest<{ revisions: BookingRevision[] }>(`/bookings/${id}/revisions`, { signal }).then(result => result.revisions) });
}

// Every booking write refreshes the whole booking (detail, history, revisions), the lists, and the reports.
const bookingWrites = (id: string) => [keys.booking(id), [...keys.bookings, "list"], ["availability"], keys.reports] as const;

export function useCreateBooking() {
  return useApiMutation((input: BookingCreate, csrfToken) => apiRequest<Booking>("/bookings", { method: "POST", body: input, csrfToken }), {
    invalidate: () => [[...keys.bookings, "list"], ["availability"], keys.reports],
  });
}

export function useCreateBookingWithClient() {
  return useApiMutation((input: BookingWithClientCreate, csrfToken) => apiRequest<Booking>("/bookings/with-client", { method: "POST", body: input, csrfToken }), {
    invalidate: () => [keys.clients, [...keys.bookings, "list"], ["availability"], keys.reports],
  });
}

export function useVisitTransition() {
  return useApiMutation(({ id, ...input }: VisitTransition & { id: string }, csrfToken) => apiRequest<Booking>(`/bookings/${id}/visit`, { method: "POST", body: input, csrfToken }), {
    invalidate: (_output, input) => bookingWrites(input.id),
  });
}

export function useVisitCorrection() {
  return useApiMutation(({ id, ...input }: VisitCorrection & { id: string }, csrfToken) => apiRequest<Booking>(`/bookings/${id}/visit/correction`, { method: "POST", body: input, csrfToken }), {
    invalidate: (_output, input) => bookingWrites(input.id),
  });
}

export function useEditBooking() {
  return useApiMutation(({ id, ...input }: BookingEdit & { id: string }, csrfToken) => apiRequest<Booking>(`/bookings/${id}`, { method: "PATCH", body: input, csrfToken }), {
    invalidate: (_output, input) => bookingWrites(input.id),
  });
}

/** Records that the booking was sent to the barber on WhatsApp (G13); the caller opens wa.me itself. */
export function useSendToBarber() {
  return useApiMutation(({ id }: { id: string }, csrfToken) =>
    apiRequest<BookingMessage>(`/bookings/${id}/sent-to-barber`, { method: "POST", body: {}, csrfToken }), {
    invalidate: (_output, input) => bookingWrites(input.id),
  });
}

// Salon work -----------------------------------------------------------------

export type SalonFilters = { from: string; to: string; branchId: string };

export function useSalonReport(filters: SalonFilters, enabled = true) {
  return useQuery({
    queryKey: ["salon", filters],
    queryFn: ({ signal }) => apiRequest<SalonReport>("/salon", { query: filters, signal }),
    enabled,
  });
}

export function useCreateSalonEntry() {
  return useApiMutation((input: SalonEntryCreate, csrfToken) =>
    apiRequest<SalonEntry>("/salon", { method: "POST", body: input, csrfToken }), {
    invalidate: () => [["salon"], keys.reports],
  });
}

export function useUpdateSalonEntry() {
  return useApiMutation(({ id, ...input }: SalonEntryUpdate & { id: string }, csrfToken) =>
    apiRequest<SalonEntry>(`/salon/${id}`, { method: "PATCH", body: input, csrfToken }), {
    invalidate: () => [["salon"], keys.reports],
  });
}

export function useSalonEntryHistory(id: string | null) {
  return useQuery({
    queryKey: ["salon", id, "history"],
    queryFn: ({ signal }) => apiRequest<{ events: SalonEntryEvent[] }>(`/salon/${id}/history`, { signal }).then(result => result.events),
    enabled: id !== null,
  });
}

export function useComprehensiveReport(filters: Omit<SalonFilters, "branchId">, enabled = true) {
  return useQuery({
    queryKey: [...keys.reports, "comprehensive", filters],
    queryFn: ({ signal }) => apiRequest<ComprehensiveReport>("/reports/comprehensive", { query: filters, signal }),
    enabled,
  });
}

// Barber collections ---------------------------------------------------------

export type CollectionFilters = { from: string; to: string; employeeId: string };

export function useCollectionReport(filters: CollectionFilters, enabled = true) {
  return useQuery({
    queryKey: ["collections", filters],
    queryFn: ({ signal }) => apiRequest<BarberCollectionReport>("/collections", { query: filters, signal }),
    enabled,
  });
}

export function useCreateCollection() {
  return useApiMutation((input: BarberCollectionCreate, csrfToken) =>
    apiRequest<BarberCollection>("/collections", { method: "POST", body: input, csrfToken }), {
    invalidate: () => [["collections"], keys.reports],
  });
}

export function useUpdateCollection() {
  return useApiMutation(({ id, ...input }: BarberCollectionUpdate & { id: string }, csrfToken) =>
    apiRequest<BarberCollection>(`/collections/${id}`, { method: "PATCH", body: input, csrfToken }), {
    invalidate: () => [["collections"], keys.reports],
  });
}

export function useCollectionHistory(id: string | null) {
  return useQuery({
    queryKey: ["collections", id, "history"],
    queryFn: ({ signal }) => apiRequest<{ events: BarberCollectionEvent[] }>(`/collections/${id}/history`, { signal }).then(result => result.events),
    enabled: id !== null,
  });
}

// Reports --------------------------------------------------------------------

// The branch filter belongs to the salon reports, since bookings have no branch.
function useReport<T>(path: string, filters: ReportFilters, page?: { offset: number }) {
  const query = { ...filters, branchId: undefined };
  return useQuery({
    queryKey: [...keys.reports, path, filters, page?.offset ?? null],
    queryFn: ({ signal }) => apiRequest<T>(`/reports/${path}`, { query: { ...query, ...(page ? { limit: PAGE_SIZE, offset: page.offset } : {}) }, signal }),
    placeholderData: keepPreviousData,
  });
}

export const useReservationReport = (filters: ReportFilters, offset: number) => useReport<ReservationReport>("reservations", filters, { offset });
export const useHaircutReport = (filters: ReportFilters) => useReport<HaircutReport>("haircuts", filters);
export const useEmployeeReport = (filters: ReportFilters) => useReport<EmployeeReport>("employees", filters);
export const useClientReport = (filters: ReportFilters) => useReport<ClientReport>("clients", filters);
export function useBookingTrackingReport(filters: ReportFilters, enabled: boolean) {
  const query = { from: filters.from, to: filters.to, employeeId: filters.employeeId, clientId: filters.clientId };
  return useQuery({
    queryKey: [...keys.reports, "tracking", query],
    queryFn: ({ signal }) => apiRequest<BookingTrackingResponse>("/reports/tracking", { query, signal }),
    enabled, placeholderData: keepPreviousData,
  });
}

// Live location ---------------------------------------------------------------

/** Every active barber's last reported position, refreshed every 15 seconds while the page is open. */
export function useBarberLocations() {
  return useQuery({ queryKey: ["locations"], queryFn: ({ signal }) => apiRequest<{ barbers: BarberLocation[] }>("/locations", { signal }).then(result => result.barbers), refetchInterval: 15_000 });
}
