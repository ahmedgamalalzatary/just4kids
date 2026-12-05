"use client";

import { useState } from "react";
import { toast } from "sonner";
import { AdminOnly } from "@/components/app-shell";
import { Field, FormAlert } from "@/components/field";
import { ErrorState, LoadingRows, PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useSettings, useUpdateSettings } from "@/lib/api/hooks";

const HOURS_ERROR = "Enter a whole number of hours from 1 to 168, or leave it empty.";

/** Empty text is null (no limit); anything else must be a whole number of hours from 1 to 168. */
function parseHours(text: string): { value: number | null } | null {
  if (!text.trim()) return { value: null };
  const value = Number(text);
  return Number.isInteger(value) && value >= 1 && value <= 168 ? { value } : null;
}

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
    update.mutate({ lateCancellationHours: parsed.value }, { onSuccess: () => toast.success("Settings saved") });
  };

  return (
    <form onSubmit={submit} noValidate className="grid max-w-sm gap-4">
      <Field label="Late cancellation hours" optional error={error} hint="A cancellation this many hours or less before the reservation goes to staff (yes / no). Leave empty to always cancel at once.">
        <Input type="number" inputMode="numeric" min={1} max={168} step={1} value={hours} onChange={event => setHours(event.target.value)} />
      </Field>
      <FormAlert error={update.error} />
      <div><Button type="submit" disabled={update.isPending}>Save settings</Button></div>
    </form>
  );
}

function SettingsScreen() {
  const settings = useSettings();
  return (
    <>
      <PageHeader title="Settings" description="Rules the WhatsApp assistant follows." />
      {settings.isPending ? <Card><LoadingRows rows={2} /></Card> : settings.isError ? <Card><ErrorState error={settings.error} onRetry={() => settings.refetch()} /></Card> : (
        <Card>
          <CardHeader>
            <CardTitle>WhatsApp cancellations</CardTitle>
            <CardDescription>When a client cancels on WhatsApp, the reservation is cancelled at once and staff get an alert. Close to the reservation, staff approve it instead.</CardDescription>
          </CardHeader>
          <CardContent><CancellationForm saved={settings.data.lateCancellationHours} /></CardContent>
        </Card>
      )}
    </>
  );
}

export default function SettingsPage() {
  return <AdminOnly><SettingsScreen /></AdminOnly>;
}
