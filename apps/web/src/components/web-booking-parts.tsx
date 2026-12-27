"use client";

import { type FormEvent, type ReactNode, useState } from "react";
import { Check, MapPin, Minus, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { type WebLanguage, webBookingText } from "@/lib/web-booking";

/** The bot's text as WhatsApp shows it: paragraphs and lines kept, *words* in bold. */
export function BotText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn("grid gap-3", className)}>
      {text.split(/\n{2,}/).map((paragraph, index) => (
        <p key={index} dir="auto" className="whitespace-pre-line">
          {paragraph.split(/(\*[^*\n]+\*)/).map((part, at) => /^\*[^*\n]+\*$/.test(part) ? <strong key={at}>{part.slice(1, -1)}</strong> : part)}
        </p>
      ))}
    </div>
  );
}

/**
 * A barber's photo. Hovering it with a mouse, or holding a finger on it, shows the full photo over the page;
 * letting go hides it again, so a normal tap still picks the barber.
 */
export function BarberFace({ src, name, language }: { src: string; name: string; language: WebLanguage }) {
  const [big, setBig] = useState(false);
  return (
    <span
      className="shrink-0 touch-manipulation select-none"
      onPointerEnter={event => { if (event.pointerType === "mouse") setBig(true); }}
      onPointerLeave={() => setBig(false)}
      onTouchStart={() => setBig(true)}
      onTouchEnd={() => setBig(false)}
      onTouchCancel={() => setBig(false)}
      onContextMenu={event => event.preventDefault()}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- the photo comes from the API behind the client's own link */}
      <img src={src} alt="" width={56} height={56} draggable={false} className="size-14 rounded-full object-cover ring-2 ring-background" />
      {big && (
        <span className="pointer-events-none fixed inset-0 z-50 grid place-items-center content-center gap-3 bg-black/60 p-6 animate-in fade-in duration-150">
          {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
          <img src={src} alt={webBookingText[language].photoOf(name)} className="h-auto max-h-[70dvh] w-auto max-w-full rounded-3xl shadow-2xl animate-in zoom-in-90" />
          <span className="text-xl font-semibold text-white">{name}</span>
        </span>
      )}
    </span>
  );
}

/** One option of a list: a big tile (days, times, the language) or a row (everything else). */
export function Tile({ children, onClick, compact }: { children: ReactNode; onClick: () => void; compact?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn("grid place-items-center rounded-2xl bg-card px-2 text-center font-semibold shadow-xs ring-1 ring-border transition hover:ring-2 hover:ring-primary active:scale-95", compact ? "h-14" : "h-20 text-lg")}>
      {children}
    </button>
  );
}
export function Row({ children, onClick, icon }: { children: ReactNode; onClick: () => void; icon?: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-16 items-center gap-3 rounded-2xl bg-card p-3 text-start font-semibold shadow-xs ring-1 ring-border transition hover:ring-2 hover:ring-primary active:scale-[0.98]">
      {icon}
      <span className="flex-1">{children}</span>
    </button>
  );
}

/** The number of adults or kids, 1 by default; the bot checks it. */
export function CountPicker({ language, onSubmit }: { language: WebLanguage; onSubmit: (count: number) => void }) {
  const text = webBookingText[language];
  const [count, setCount] = useState(1);
  return (
    <div className="grid gap-6">
      <div className="flex items-center justify-center gap-6">
        <Button type="button" variant="outline" size="icon" className="size-14 rounded-full" aria-label={text.fewer} disabled={count <= 1} onClick={() => setCount(value => value - 1)}><Minus className="size-6" /></Button>
        <output aria-live="polite" className="w-16 text-center text-5xl font-semibold" data-numeric>{count}</output>
        <Button type="button" variant="outline" size="icon" className="size-14 rounded-full" aria-label={text.more} disabled={count >= 50} onClick={() => setCount(value => value + 1)}><Plus className="size-6" /></Button>
      </div>
      <Button size="lg" onClick={() => onSubmit(count)}>{text.next}</Button>
    </div>
  );
}

/** Type part of the area's name and pick it from the bot's list of areas. */
export function AreaSearch({ language, areas, onPick }: { language: WebLanguage; areas: string[]; onPick: (area: string) => void }) {
  const text = webBookingText[language];
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const matches = words ? areas.filter(name => name.toLowerCase().includes(words)) : areas;
  return (
    <div className="grid gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label={text.searchArea} className="h-12 ps-10" value={query} onChange={event => setQuery(event.target.value)} placeholder={text.searchArea} />
      </div>
      <ul aria-label={text.searchArea} className="grid max-h-80 overflow-y-auto rounded-xl border">
        {matches.map(name => (
          <li key={name}>
            <button type="button" onClick={() => onPick(name)} className="flex w-full items-center gap-2 border-b px-3 py-3 text-start last:border-b-0 hover:bg-secondary">
              <MapPin className="size-4 shrink-0 text-primary" /> {name}
            </button>
          </li>
        ))}
        {!matches.length && <li className="px-3 py-3 text-muted-foreground">{text.noArea}</li>}
      </ul>
    </div>
  );
}

const HOME_FIELDS = ["block", "street", "houseNumber", "buildingName", "avenue", "floor", "apartment", "gate", "blueNumber"] as const;
const HOME_REQUIRED = new Set<string>(["block", "street"]);
const HOSPITAL_FIELDS = ["wing", "floor", "room"] as const;

/**
 * The address the bot asks for, as a form: block, street, and house or building (the rest optional), or the hospital's wing, floor
 * and room; a Google Maps link is optional. The bot checks it and asks for anything missing. A booking's form (secondPhone) also
 * has the optional 2nd mobile number, sent as null when left empty; an address change has none.
 */
export function AddressForm({ language, kind, secondPhone: askPhone = false, onSubmit }: {
  language: WebLanguage; kind: "home" | "hospital"; secondPhone?: boolean;
  onSubmit: (address: Record<string, string | null>, mapsUrl: string | null, secondPhone?: string | null) => void;
}) {
  const text = webBookingText[language];
  const fields = kind === "hospital" ? HOSPITAL_FIELDS : HOME_FIELDS;
  const labels: Record<string, string> = kind === "hospital" ? text.hospital : text.home;
  const [values, setValues] = useState<Record<string, string>>({});
  const [mapsUrl, setMapsUrl] = useState("");
  const [phone, setPhone] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    const address = Object.fromEntries(fields.map(field => [field, values[field]?.trim() || null]));
    if (askPhone) onSubmit(address, mapsUrl.trim() || null, phone.trim() || null);
    else onSubmit(address, mapsUrl.trim() || null);
  }
  const optional = (field: string) => kind === "home" && !HOME_REQUIRED.has(field) && field !== "houseNumber" && field !== "buildingName";
  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid grid-cols-2 gap-3">
        {fields.map(field => (
          <div key={field} className="grid gap-1.5">
            <Label htmlFor={`address-${field}`}>{labels[field]}{optional(field) && <span className="font-normal text-muted-foreground"> ({text.optional})</span>}</Label>
            <Input id={`address-${field}`} value={values[field] ?? ""} onChange={event => setValues(current => ({ ...current, [field]: event.target.value }))} required={kind === "hospital" || HOME_REQUIRED.has(field)} maxLength={200} />
          </div>
        ))}
      </div>
      {kind === "home" && <p className="-mt-2 text-sm text-muted-foreground">{text.houseOrBuilding}</p>}
      <div className="grid gap-1.5">
        <Label htmlFor="address-maps">{text.mapsUrl} <span className="font-normal text-muted-foreground">({text.optional})</span></Label>
        <Input id="address-maps" type="url" dir="ltr" inputMode="url" value={mapsUrl} onChange={event => setMapsUrl(event.target.value)} maxLength={500} placeholder="https://maps.app.goo.gl/…" />
      </div>
      {askPhone && (
        <div className="grid gap-1.5">
          <Label htmlFor="address-second-phone">{text.secondPhone} <span className="font-normal text-muted-foreground">({text.optional})</span></Label>
          <Input id="address-second-phone" type="tel" dir="ltr" inputMode="tel" autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)} maxLength={40} placeholder="50000000" />
        </div>
      )}
      <Button type="submit" size="lg"><Check className="size-5" /> {text.next}</Button>
    </form>
  );
}
