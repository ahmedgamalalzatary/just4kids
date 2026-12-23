"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import type { TravelResponse } from "@just4kids/contracts";
import { AdminOnly } from "@/components/app-shell";
import { Field, FormAlert } from "@/components/field";
import { ErrorState, LoadingRows, PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCreateGovernorate, useDeleteGovernorate, useRenameGovernorate, useTravel, useUpdateTravel } from "@/lib/api/hooks";
import { parseMinutes } from "@/lib/duration";
import { matchesSearch } from "@/lib/search";

const selectClass = "h-9 rounded-md border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25";
const OVERRIDE_ERROR = "Each override needs two different areas, once per pair.";
const MINUTES_ERROR = "Travel must be a whole number of minutes from 0 to 480.";
/** A travel time typed in minutes. */
const MinutesInput = ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => (
  <Input className="h-9 w-20" type="number" inputMode="numeric" min={0} max={480} step={1} aria-label={label} value={value} onChange={event => onChange(event.target.value)} />
);
const pairKey = (a: string, b: string) => (a <= b ? `${a}|${b}` : `${b}|${a}`);

function Governorates({ travel }: { travel: TravelResponse }) {
  const create = useCreateGovernorate(), rename = useRenameGovernorate(), remove = useDeleteGovernorate();
  const [name, setName] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const busy = create.isPending || rename.isPending || remove.isPending;
  return (
    <div className="grid gap-4">
      <ul className="divide-y divide-border rounded-md border border-border">
        {travel.governorates.map(governorate => {
          const value = names[governorate.id] ?? governorate.name;
          return (
            <li key={governorate.id} className="flex flex-wrap items-center gap-2 p-3">
              <Input className="max-w-xs" aria-label={`Name of ${governorate.name}`} value={value} onChange={event => setNames({ ...names, [governorate.id]: event.target.value })} />
              <Button type="button" variant="outline" size="sm" disabled={busy || !value.trim() || value.trim() === governorate.name} onClick={() => rename.mutate({ id: governorate.id, name: value.trim() }, { onSuccess: () => toast.success("Governorate renamed") })}>Rename</Button>
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { if (window.confirm(`Delete ${governorate.name}? Its travel times go, and its areas and branches are left with no governorate.`)) remove.mutate({ id: governorate.id }, { onSuccess: () => toast.success("Governorate deleted") }); }}><Trash2 aria-hidden />Delete</Button>
            </li>
          );
        })}
      </ul>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); if (name.trim()) create.mutate({ name: name.trim() }, { onSuccess: () => { setName(""); toast.success("Governorate added"); } }); }}>
        <Field label="New governorate"><Input className="max-w-xs" value={name} onChange={event => setName(event.target.value)} /></Field>
        <Button type="submit" disabled={busy || !name.trim()}><Plus aria-hidden />Add governorate</Button>
      </form>
      <FormAlert error={create.error ?? rename.error ?? remove.error} />
    </div>
  );
}

/** The governorate × governorate table: one value per pair, shown in both cells. */
function GovernorateTable({ travel }: { travel: TravelResponse }) {
  const update = useUpdateTravel();
  const [times, setTimes] = useState<Record<string, string>>(() => Object.fromEntries(travel.governorateTimes.map(row => [pairKey(row.a, row.b), String(row.minutes)])));
  const [error, setError] = useState<string | undefined>();
  const save = () => {
    const ids = new Set(travel.governorates.map(item => item.id));
    const filled = Object.entries(times).filter(([key, value]) => value.trim() !== "" && key.split("|").every(id => ids.has(id)));
    if (filled.some(([, value]) => parseMinutes(value, 0, 480) === null)) { setError(MINUTES_ERROR); return; }
    setError(undefined);
    const governorateTimes = filled
      .map(([key, value]) => { const [a, b] = key.split("|") as [string, string]; return { a, b, minutes: Number(value) }; })
      .sort((x, y) => x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
    update.mutate({ governorateTimes }, { onSuccess: () => toast.success("Travel table saved") });
  };
  return (
    <div className="grid gap-4">
      <Table aria-label="Travel between governorates">
        <TableHeader>
          <TableRow>
            <TableHead><span className="sr-only">From</span></TableHead>
            {travel.governorates.map(column => <TableHead key={column.id}>{column.name}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {travel.governorates.map(row => (
            <TableRow key={row.id}>
              <TableHead scope="row">{row.name}</TableHead>
              {travel.governorates.map(column => (
                <TableCell key={column.id}>
                  <MinutesInput label={`${row.name} to ${column.name}`} value={times[pairKey(row.id, column.id)] ?? ""} onChange={value => setTimes({ ...times, [pairKey(row.id, column.id)]: value })} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <FormAlert error={update.error} />
      <div><Button type="button" disabled={update.isPending} onClick={save}>Save travel table</Button></div>
    </div>
  );
}

/** A governorate dropdown per area or branch; only the rows that changed are saved. */
function PlaceGovernorates({ kind, travel }: { kind: "area" | "branch"; travel: TravelResponse }) {
  const update = useUpdateTravel();
  const places = kind === "area" ? travel.areas : travel.branches;
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const changed = places.filter(place => place.id in chosen && (chosen[place.id] || null) !== place.governorateId);
  const save = () => {
    const rows = changed.map(place => ({ id: place.id, governorateId: chosen[place.id] || null }));
    const body = kind === "area" ? { areaGovernorates: rows.map(row => ({ areaId: row.id, governorateId: row.governorateId })) } : { branchGovernorates: rows.map(row => ({ branchId: row.id, governorateId: row.governorateId })) };
    update.mutate(body, { onSuccess: () => { setChosen({}); toast.success(kind === "area" ? "Area governorates saved" : "Branch governorates saved"); } });
  };
  const shown = places.filter(place => matchesSearch(place.name, search));
  return (
    <div className="grid gap-3">
      {kind === "area" ? <Field label="Search areas"><Input type="search" className="max-w-xs" value={search} onChange={event => setSearch(event.target.value)} /></Field> : null}
      <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {shown.map(place => (
          <li key={place.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="min-w-0 break-words text-sm">{place.name}{"enabled" in place && !place.enabled ? <span className="text-muted-foreground"> (stopped)</span> : null}</span>
            <select className={selectClass} aria-label={`Governorate of ${place.name}`} value={chosen[place.id] ?? place.governorateId ?? ""} onChange={event => setChosen({ ...chosen, [place.id]: event.target.value })}>
              <option value="">No governorate</option>
              {travel.governorates.map(governorate => <option key={governorate.id} value={governorate.id}>{governorate.name}</option>)}
            </select>
          </li>
        ))}
      </ul>
      <FormAlert error={update.error} />
      <div><Button type="button" disabled={update.isPending || !changed.length} onClick={save}>{kind === "area" ? "Save area governorates" : "Save branch governorates"}</Button></div>
    </div>
  );
}

/** Each barber's optional base (an area or a branch), where the first reservation of the day is counted from. */
function BarberBases({ travel }: { travel: TravelResponse }) {
  const update = useUpdateTravel();
  const current = (barber: TravelResponse["barbers"][number]) => barber.areaId ? `area:${barber.areaId}` : barber.branchId ? `branch:${barber.branchId}` : "";
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const changed = travel.barbers.filter(barber => barber.id in chosen && chosen[barber.id] !== current(barber));
  const save = () => {
    const barberBases = changed.map(barber => {
      const [kind, id] = (chosen[barber.id] ?? "").split(":");
      return { barberId: barber.id, areaId: kind === "area" ? id! : null, branchId: kind === "branch" ? id! : null };
    });
    update.mutate({ barberBases }, { onSuccess: () => { setChosen({}); toast.success("Barber bases saved"); } });
  };
  return (
    <div className="grid gap-3">
      <ul className="divide-y divide-border rounded-md border border-border">
        {travel.barbers.map(barber => (
          <li key={barber.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="text-sm">{barber.name}</span>
            <select className={selectClass} aria-label={`Base of ${barber.name}`} value={chosen[barber.id] ?? current(barber)} onChange={event => setChosen({ ...chosen, [barber.id]: event.target.value })}>
              <option value="">No base</option>
              <optgroup label="Branches">{travel.branches.map(branch => <option key={branch.id} value={`branch:${branch.id}`}>{branch.name}</option>)}</optgroup>
              <optgroup label="Areas">{travel.areas.map(area => <option key={area.id} value={`area:${area.id}`}>{area.name}</option>)}</optgroup>
            </select>
          </li>
        ))}
      </ul>
      <FormAlert error={update.error} />
      <div><Button type="button" disabled={update.isPending || !changed.length} onClick={save}>Save barber bases</Button></div>
    </div>
  );
}

// minutes is kept as typed until saving.
type Override = { key: number; a: string; b: string; minutes: string };

/** Area-to-area travel, used instead of the governorate table for that pair. */
function AreaOverrides({ travel }: { travel: TravelResponse }) {
  const update = useUpdateTravel();
  const [rows, setRows] = useState<Override[]>(() => travel.areaTimes.map((row, key) => ({ key, ...row, minutes: String(row.minutes) })));
  const [nextKey, setNextKey] = useState(travel.areaTimes.length);
  const [error, setError] = useState<string | undefined>();
  const change = (key: number, patch: Partial<Override>) => setRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row));
  const save = () => {
    const keys = rows.map(row => pairKey(row.a, row.b));
    if (rows.some(row => !row.a || !row.b || row.a === row.b) || new Set(keys).size !== keys.length) { setError(OVERRIDE_ERROR); return; }
    if (rows.some(row => parseMinutes(row.minutes, 0, 480) === null)) { setError(MINUTES_ERROR); return; }
    setError(undefined);
    update.mutate({ areaTimes: rows.map(row => { const minutes = Number(row.minutes); return row.a <= row.b ? { a: row.a, b: row.b, minutes } : { a: row.b, b: row.a, minutes }; }) }, { onSuccess: () => toast.success("Area overrides saved") });
  };
  const areaSelect = (row: Override, side: "a" | "b", label: string) => (
    <select className={selectClass} aria-label={label} value={row[side]} onChange={event => change(row.key, { [side]: event.target.value })}>
      <option value="">Choose an area</option>
      {travel.areas.map(area => <option key={area.id} value={area.id}>{area.name}</option>)}
    </select>
  );
  return (
    <div className="grid gap-3">
      {rows.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {rows.map((row, index) => (
            <li key={row.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
              {areaSelect(row, "a", `Override ${index + 1} first area`)}
              <span aria-hidden>↔</span>
              {areaSelect(row, "b", `Override ${index + 1} second area`)}
              <MinutesInput label={`Override ${index + 1} minutes`} value={row.minutes} onChange={minutes => change(row.key, { minutes })} />
              <span className="text-sm text-muted-foreground">min</span>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove override ${index + 1}`} onClick={() => setRows(current => current.filter(item => item.key !== row.key))}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">No overrides: the governorate table is used for every pair of areas.</p>}
      <div><Button type="button" variant="outline" size="sm" onClick={() => { setRows([...rows, { key: nextKey, a: "", b: "", minutes: "30" }]); setNextKey(nextKey + 1); }}><Plus aria-hidden />Add override</Button></div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <FormAlert error={update.error} />
      <div><Button type="button" disabled={update.isPending} onClick={save}>Save area overrides</Button></div>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function TravelScreen() {
  const travel = useTravel();
  return (
    <>
      <PageHeader title="Travel times" description="How long a barber needs between two visits. Nothing is required: an empty value counts as no travel." />
      {travel.isPending ? <Card><LoadingRows rows={4} /></Card> : travel.isError ? <Card><ErrorState error={travel.error} onRetry={() => travel.refetch()} /></Card> : (
        <div className="grid gap-6">
          <Section title="Governorates" description="The governorates areas and branches are grouped in."><Governorates travel={travel.data} /></Section>
          <Section title="Travel between governorates" description="Travel from one governorate to another, the same both ways, in minutes. Empty is no travel."><GovernorateTable travel={travel.data} /></Section>
          <Section title="Area governorates" description="Which governorate each area is in. An area with no governorate counts as no travel."><PlaceGovernorates kind="area" travel={travel.data} /></Section>
          <Section title="Branch governorates" description="Which governorate each salon branch is in, for barbers based at a branch."><PlaceGovernorates kind="branch" travel={travel.data} /></Section>
          <Section title="Barber bases" description="Where a barber's first visit of the day is counted from. No base: the first visit has no travel."><BarberBases travel={travel.data} /></Section>
          <Section title="Area overrides" description="Travel between two particular areas, used instead of the governorate table."><AreaOverrides travel={travel.data} /></Section>
        </div>
      )}
    </>
  );
}

export default function TravelPage() {
  return <AdminOnly><TravelScreen /></AdminOnly>;
}
