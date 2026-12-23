"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import type { SettingsResponse } from "@just4kids/contracts";
import { AdminOnly } from "@/components/app-shell";
import { Field, FormAlert } from "@/components/field";
import { ErrorState, LoadingRows, PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useAddHoliday, useEmployees, useHolidays, useRemoveHoliday, useSettings, useUpdateSettings } from "@/lib/api/hooks";
import { parseMinutes } from "@/lib/duration";
import { formatDate, kuwaitNow } from "@/lib/kuwait-time";

const HOURS_ERROR = "Enter a whole number of hours from 1 to 168, or leave it empty.";
const ROWS_ERROR = "Each number of children can have one row only, from 0 to 20.";
const selectClass = "h-10 rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25";

/** Empty text is null (no limit); anything else must be a whole number of hours from 1 to 168. */
function parseHours(text: string): { value: number | null } | null {
  if (!text.trim()) return { value: null };
  const value = Number(text);
  return Number.isInteger(value) && value >= 1 && value <= 168 ? { value } : null;
}
const MINUTES_ERROR = "Visit lengths must be whole minutes from 1 to 480, and the extra service from 0 to 240.";

/** Starts from the saved value; the page mounts it only once the settings have loaded. */
function CancellationForm({ saved }: { saved: number | null }) {
  const update = useUpdateSettings();
  const [hours, setHours] = useState(saved?.toString() ?? "");
  const [error, setError] = useState<string | undefined>();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseHours(hours);
    if (!parsed) { setError(HOURS_ERROR); return; }
    setError(undefined);
    update.mutate({ lateCancellationHours: parsed.value }, { onSuccess: () => toast.success("Cancellation setting saved") });
  };

  return (
    <form onSubmit={submit} noValidate className="grid max-w-sm gap-4">
      <Field label="Late cancellation hours" optional error={error} hint="A cancellation this many hours or less before the reservation goes to staff (yes / no). Leave empty to always cancel at once.">
        <Input type="number" inputMode="numeric" min={1} max={168} step={1} value={hours} onChange={event => setHours(event.target.value)} />
      </Field>
      <FormAlert error={update.error} />
      <div><Button type="submit" disabled={update.isPending}>Save cancellation setting</Button></div>
    </form>
  );
}

// Minutes are kept as typed until saving.
// extra: the extra service minutes for that many children; empty uses the single value.
type Row = { key: number; children: string; minutes: string; autoApprove: boolean; extra: string };

/** The visit length table (one row per number of children), the length for other counts, and what an extra service adds. */
function VisitLengthsForm({ saved }: { saved: SettingsResponse }) {
  const update = useUpdateSettings();
  const [rows, setRows] = useState<Row[]>(() => saved.visitLengths.map((row, key) => ({ key, children: String(row.children), minutes: String(row.minutes), autoApprove: row.autoApprove, extra: row.extraMinutes === null ? "" : String(row.extraMinutes) })));
  const [nextKey, setNextKey] = useState(saved.visitLengths.length);
  const [defaultMinutes, setDefaultMinutes] = useState(String(saved.defaultVisitMinutes));
  const [extraMinutes, setExtraMinutes] = useState(String(saved.extraServiceMinutes));
  const [error, setError] = useState<string | undefined>();
  const change = (key: number, patch: Partial<Row>) => setRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row));
  const add = () => {
    const children = Math.min(20, Math.max(0, ...rows.map(row => Number(row.children) || 0)) + 1);
    setRows(current => [...current, { key: nextKey, children: String(children), minutes: "60", autoApprove: false, extra: "" }]);
    setNextKey(nextKey + 1);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const counts = rows.map(row => Number(row.children));
    if (rows.some(row => !row.children.trim()) || counts.some(count => !Number.isInteger(count) || count < 0 || count > 20) || new Set(counts).size !== counts.length) { setError(ROWS_ERROR); return; }
    const lengths = rows.map(row => parseMinutes(row.minutes, 1, 480)), extras = rows.map(row => row.extra.trim() ? parseMinutes(row.extra, 0, 240) : undefined), defaultVisitMinutes = parseMinutes(defaultMinutes, 1, 480), extraServiceMinutes = parseMinutes(extraMinutes, 0, 240);
    if (lengths.some(minutes => minutes === null) || extras.some(minutes => minutes === null) || defaultVisitMinutes === null || extraServiceMinutes === null) { setError(MINUTES_ERROR); return; }
    setError(undefined);
    const visitLengths = rows.map((row, index) => ({ children: Number(row.children), minutes: lengths[index]!, autoApprove: row.autoApprove, extraMinutes: extras[index] ?? null })).sort((a, b) => a.children - b.children);
    update.mutate({ defaultVisitMinutes, extraServiceMinutes, visitLengths }, { onSuccess: () => toast.success("Visit lengths saved") });
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <Table aria-label="Visit length by number of children">
        <TableHeader>
          <TableRow>
            <TableHead>Children</TableHead>
            <TableHead>Visit length (minutes)</TableHead>
            <TableHead>Extra service (minutes)</TableHead>
            <TableHead>Auto-approve</TableHead>
            <TableHead><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(row => (
            <TableRow key={row.key}>
              <TableCell><Input className="w-24" type="number" inputMode="numeric" min={0} max={20} step={1} aria-label={`Number of children, row ${rows.indexOf(row) + 1}`} value={row.children} onChange={event => change(row.key, { children: event.target.value })} /></TableCell>
              <TableCell>
                <Input className="w-24" type="number" inputMode="numeric" min={1} max={480} step={1} aria-label={`Minutes for ${row.children} children`} value={row.minutes} onChange={event => change(row.key, { minutes: event.target.value })} />
              </TableCell>
              <TableCell>
                <Input className="w-24" type="number" inputMode="numeric" min={0} max={240} step={1} placeholder={extraMinutes} aria-label={`Extra service minutes for ${row.children} children`} value={row.extra} onChange={event => change(row.key, { extra: event.target.value })} />
              </TableCell>
              <TableCell><input type="checkbox" className="size-4 accent-primary" aria-label={`Auto-approve ${row.children} children`} checked={row.autoApprove} onChange={event => change(row.key, { autoApprove: event.target.checked })} /></TableCell>
              <TableCell className="text-end">
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${row.children} children`} onClick={() => setRows(current => current.filter(item => item.key !== row.key))}><Trash2 /></Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div><Button type="button" variant="outline" size="sm" onClick={add}><Plus aria-hidden />Add row</Button></div>
      <div className="grid gap-4 sm:grid-cols-2 sm:max-w-2xl">
        <Field label="Other numbers of children (minutes)" hint="Used when the number of children has no row.">
          <Input type="number" inputMode="numeric" min={1} max={480} step={1} value={defaultMinutes} onChange={event => setDefaultMinutes(event.target.value)} />
        </Field>
        <Field label="Extra service adds (minutes)" hint="Used when a row has no extra service minutes. 0: nothing.">
          <Input type="number" inputMode="numeric" min={0} max={240} step={1} value={extraMinutes} onChange={event => setExtraMinutes(event.target.value)} />
        </Field>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <FormAlert error={update.error} />
      <div><Button type="submit" disabled={update.isPending}>Save visit lengths</Button></div>
    </form>
  );
}

/** The barber of every WhatsApp visit with an extra service; empty lets any barber take it. */
function ExtraBarberForm({ saved }: { saved: string | null }) {
  const update = useUpdateSettings();
  const employees = useEmployees();
  const [barberId, setBarberId] = useState(saved ?? "");
  // A disabled barber stays listed while chosen, so the saved choice is shown as it is.
  const barbers = (employees.data ?? []).filter(employee => employee.enabled || employee.id === saved);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    update.mutate({ extraServiceBarberId: barberId || null }, { onSuccess: () => toast.success("Extra services barber saved") });
  };

  return (
    <form onSubmit={submit} noValidate className="grid max-w-sm gap-4">
      <Field label="Extra services barber" hint="A WhatsApp visit with an extra service is booked only with this barber, on their free days and times. If they are disabled, any barber can take it.">
        <select className={selectClass} value={barberId} disabled={employees.isPending} onChange={event => setBarberId(event.target.value)}>
          <option value="">Any barber</option>
          {barbers.map(barber => <option key={barber.id} value={barber.id}>{barber.displayName}{barber.enabled ? "" : " (disabled)"}</option>)}
        </select>
      </Field>
      {employees.isError ? <p role="alert" className="text-sm text-destructive">Could not load the barbers.</p> : null}
      <FormAlert error={update.error} />
      <div><Button type="submit" disabled={update.isPending || employees.isPending}>Save extra services barber</Button></div>
    </form>
  );
}

const HOLIDAY_ERROR = "Choose the day and write the Arabic message.";

/** Days the whole salon is closed: WhatsApp clients who pick one get its message, and staff booking it see a warning. */
function HolidaysForm() {
  const holidays = useHolidays();
  const addHoliday = useAddHoliday();
  const removeHoliday = useRemoveHoliday();
  const [date, setDate] = useState("");
  const [messageAr, setMessageAr] = useState("");
  const [messageEn, setMessageEn] = useState("");
  const [error, setError] = useState<string | undefined>();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!date || !messageAr.trim()) { setError(HOLIDAY_ERROR); return; }
    setError(undefined);
    addHoliday.mutate({ date, messageAr: messageAr.trim(), messageEn: messageEn.trim() || null }, {
      onSuccess: () => { toast.success("Holiday added"); setDate(""); setMessageAr(""); setMessageEn(""); },
    });
  };

  return (
    <div className="grid gap-6">
      {holidays.isPending ? <LoadingRows rows={2} /> : holidays.isError ? <ErrorState error={holidays.error} onRetry={() => holidays.refetch()} /> : (
        <Table aria-label="Holidays">
          <TableHeader>
            <TableRow>
              <TableHead>Day</TableHead>
              <TableHead>Arabic message</TableHead>
              <TableHead>English message</TableHead>
              <TableHead><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {holidays.data.length ? holidays.data.map(holiday => (
              <TableRow key={holiday.date}>
                <TableCell className="whitespace-nowrap" data-numeric>{formatDate(holiday.date)}</TableCell>
                <TableCell className="whitespace-normal" dir="rtl" lang="ar">{holiday.messageAr}</TableCell>
                <TableCell className="whitespace-normal">{holiday.messageEn ?? <span className="text-muted-foreground">Arabic message</span>}</TableCell>
                <TableCell className="text-end">
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove holiday ${holiday.date}`} disabled={removeHoliday.isPending} onClick={() => removeHoliday.mutate({ date: holiday.date }, { onSuccess: () => toast.success("Holiday removed") })}><Trash2 /></Button>
                </TableCell>
              </TableRow>
            )) : (
              <TableRow><TableCell colSpan={4} className="text-muted-foreground">No holidays coming up.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      )}
      <FormAlert error={removeHoliday.error} />
      <form onSubmit={submit} noValidate className="grid gap-4 sm:max-w-2xl">
        <Field label="Holiday date">
          <Input type="date" dir="ltr" className="w-48" min={kuwaitNow().date} value={date} onChange={event => setDate(event.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Message in Arabic" hint="Sent to WhatsApp clients who pick this day.">
            <Textarea dir="rtl" lang="ar" rows={3} maxLength={1000} value={messageAr} onChange={event => setMessageAr(event.target.value)} />
          </Field>
          <Field label="Message in English" optional hint="Sent to English chats. Empty: the Arabic message.">
            <Textarea dir="ltr" rows={3} maxLength={1000} value={messageEn} onChange={event => setMessageEn(event.target.value)} />
          </Field>
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <FormAlert error={addHoliday.error} />
        <div><Button type="submit" disabled={addHoliday.isPending}><Plus aria-hidden />Add holiday</Button></div>
      </form>
    </div>
  );
}

function SettingsScreen() {
  const settings = useSettings();
  return (
    <>
      <PageHeader title="Settings" description="Rules the WhatsApp assistant follows." />
      {settings.isPending ? <Card><LoadingRows rows={2} /></Card> : settings.isError ? <Card><ErrorState error={settings.error} onRetry={() => settings.refetch()} /></Card> : (
        <div className="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle>WhatsApp cancellations</CardTitle>
              <CardDescription>When a client cancels on WhatsApp, the reservation is cancelled at once and staff get an alert. Close to the reservation, staff approve it instead.</CardDescription>
            </CardHeader>
            <CardContent><CancellationForm saved={settings.data.lateCancellationHours} /></CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Visit length</CardTitle>
              <CardDescription>How long a WhatsApp visit is for each number of children (0 is adults only). Lengths are in minutes; an empty extra service uses the value below. WhatsApp offers whole hours, so it rounds minutes up to the next hour (45 minutes is booked as 1 hour there). Auto-approve books a confirmed WhatsApp request at once with the suggested barber, unless its area needs staff (Areas page).</CardDescription>
            </CardHeader>
            <CardContent><VisitLengthsForm saved={settings.data} /></CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Extra services</CardTitle>
              <CardDescription>On WhatsApp the client chooses the extra service before the day, so the days and times offered are the chosen barber&apos;s only.</CardDescription>
            </CardHeader>
            <CardContent><ExtraBarberForm saved={settings.data.extraServiceBarberId} /></CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Holidays</CardTitle>
              <CardDescription>Days the whole salon is closed. WhatsApp still lists the day, and a client who picks it gets the message in their language, then chooses another day. Staff making a reservation on that day see a warning but can still save it.</CardDescription>
            </CardHeader>
            <CardContent><HolidaysForm /></CardContent>
          </Card>
        </div>
      )}
    </>
  );
}

export default function SettingsPage() {
  return <AdminOnly><SettingsScreen /></AdminOnly>;
}
