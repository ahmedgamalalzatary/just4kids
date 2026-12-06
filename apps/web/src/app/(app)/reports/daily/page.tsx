"use client";

import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { Detail, EmptyState, ErrorState, LoadingRows, Ltr } from "@/components/page";
import { dailyReportDay, printableTable, reservedHoursLabel, useReportFilters } from "@/components/reports";
import { VisitStatusBadge, visitStatusLabels } from "@/components/status";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDailyReport, useEmployees } from "@/lib/api/hooks";
import type { Booking } from "@/lib/api/types";
import { formatDate, formatDuration, formatTime, formatWindow } from "@/lib/kuwait-time";
import { dailyBarberReport, type DailySummary } from "@/lib/reports";
import { cn } from "@/lib/utils";

function haircuts(value: { adult: number; child: number; special: number }) {
  return [`${value.adult} adults`, `${value.child} children`, value.special ? `${value.special} special needs` : null].filter(Boolean).join(", ");
}

function Summary({ value }: { value: DailySummary }) {
  const statuses = (Object.keys(visitStatusLabels) as (keyof typeof visitStatusLabels)[]).filter(status => value.statuses[status] > 0)
    .map(status => `${value.statuses[status]} ${visitStatusLabels[status]}`).join(", ");
  return (
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
      <Detail label="Reservations">
        <span className="inline-flex flex-col"><span className="font-medium" data-numeric>{value.reservations}</span><span className="text-xs text-muted-foreground" data-numeric>{statuses}</span></span>
      </Detail>
      <Detail label="Haircuts">
        <span className="inline-flex flex-col"><span className="font-medium" data-numeric>{value.haircuts.adult + value.haircuts.child}</span><span className="text-xs text-muted-foreground" data-numeric>{haircuts(value.haircuts)}</span></span>
      </Detail>
      <Detail label="Completed haircuts"><span data-numeric>{value.completedHaircuts.adult + value.completedHaircuts.child}</span></Detail>
      <Detail label={reservedHoursLabel}>{formatDuration(value.reservedMinutes)}</Detail>
      <Detail label="Working time">{value.firstStart && value.lastEnd ? <span data-numeric>{formatTime(value.firstStart)} – {formatTime(value.lastEnd)}</span> : "—"}</Detail>
    </dl>
  );
}

function Reservations({ bookings }: { bookings: Booking[] }) {
  return (
    <Table className={printableTable}>
      <TableHeader>
        <TableRow>
          <TableHead className="ps-5">Time</TableHead>
          <TableHead>Reference</TableHead>
          <TableHead>Client</TableHead>
          <TableHead>Area</TableHead>
          <TableHead>Haircuts</TableHead>
          <TableHead>Notes</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {bookings.map(booking => (
          <TableRow key={booking.id} className={cn((booking.visitStatus === "cancelled" || booking.visitStatus === "no_show") && "text-muted-foreground")}>
            <TableCell className="ps-5 font-medium" data-numeric>{formatWindow(booking.startTime, booking.endTime)}</TableCell>
            <TableCell><Link href={`/bookings/${booking.id}`} className="underline-offset-4 hover:underline"><Ltr>{booking.reference}</Ltr></Link></TableCell>
            <TableCell><Ltr>{booking.client.phone}</Ltr></TableCell>
            <TableCell>{booking.address.area}</TableCell>
            <TableCell data-numeric>{haircuts({ adult: booking.adultCount, child: booking.childCount, special: booking.specialChildCount })}</TableCell>
            <TableCell className="max-w-64 whitespace-normal text-sm">{booking.notes ?? "—"}</TableCell>
            <TableCell><VisitStatusBadge status={booking.visitStatus} /></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function DailyReportPage() {
  const { filters, isAdmin } = useReportFilters();
  const day = dailyReportDay(filters);
  const report = useDailyReport(day, filters.employeeId || null);
  const employees = useEmployees(isAdmin && Boolean(filters.employeeId));
  const barber = filters.employeeId ? employees.data?.find(employee => employee.id === filters.employeeId)?.displayName ?? "…" : null;
  const heading = (
    <div className="flex flex-col gap-1">
      <h2 className="text-lg font-semibold">{isAdmin ? "Daily barber report" : "My day"}</h2>
      <p className="text-sm text-muted-foreground">{formatDate(day)} (Kuwait time).{barber ? ` Barber: ${barber}.` : ""}{isAdmin ? "" : " Only visits assigned to you."}</p>
    </div>
  );
  if (report.isPending) return <>{heading}<Card><LoadingRows /></Card></>;
  if (report.isError) return <>{heading}<Card><ErrorState error={report.error} onRetry={() => report.refetch()} /></Card></>;
  const { barbers, totals } = dailyBarberReport(report.data);
  if (barbers.length === 0) return <>{heading}<Card><EmptyState icon={CalendarDays} title="No reservations on this day" description="Choose another day or barber." /></Card></>;

  return (
    <div className={cn("flex flex-col gap-6", report.isPlaceholderData && "opacity-60")}>
      {heading}
      {barbers.length > 1 ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>All barbers</CardTitle>
              <CardDescription>Cancelled and no-show visits count as reservations, not as haircuts or hours.</CardDescription>
            </div>
          </CardHeader>
          <CardContent><Summary value={totals} /></CardContent>
        </Card>
      ) : null}
      {barbers.map(item => (
        <Card key={item.employeeId} className="break-inside-avoid-page">
          <CardHeader><CardTitle>{item.displayName}</CardTitle></CardHeader>
          <CardContent><Summary value={item.summary} /></CardContent>
          <Reservations bookings={item.bookings} />
        </Card>
      ))}
    </div>
  );
}
