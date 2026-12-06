"use client";

import { Suspense, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Printer } from "lucide-react";
import { LoadingRows, PageHeader } from "@/components/page";
import { DailyFilterBar, ReportFilterBar, ReportScope, ReportTabs, SalonFilterBar } from "@/components/reports";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/api/session";

export default function ReportsLayout({ children }: { children: ReactNode }) {
  const isAdmin = useSession().data?.account.role === "admin";
  const pathname = usePathname();
  // The salon and comprehensive reports use a from/to/branch filter instead of the reservation filters.
  const salonReports = pathname === "/reports/salon" || pathname === "/reports/comprehensive";
  return (
    <>
      <div data-print-hidden>
        <PageHeader
          title="Reports"
          description={isAdmin ? "Reservations, daily barber reports, haircuts, barber performance, collections and salon reports with filters and details." : "Your reservations, haircuts and performance from visits assigned to you."}
          actions={<Button variant="outline" onClick={() => window.print()}><Printer aria-hidden />Print</Button>}
        />
      </div>
      {/* Filters live in the address, which is read on the client. */}
      <Suspense fallback={<Card><LoadingRows /></Card>}>
        <div className="flex flex-col gap-6">
          <ReportTabs />
          {pathname === "/reports/daily" ? <DailyFilterBar /> : salonReports ? <SalonFilterBar /> : <><ReportFilterBar /><ReportScope /></>}
          {children}
        </div>
      </Suspense>
    </>
  );
}
