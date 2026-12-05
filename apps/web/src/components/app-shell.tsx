"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { CalendarClock, CalendarDays, CalendarPlus, ChartColumn, ChartPie, ClipboardList, Coins, House, LocateFixed, LogOut, MapPin, Menu, Route, Scissors, Settings, Store, UserRound, Users, type LucideIcon } from "lucide-react";
import { Wordmark } from "@/components/brand";
import { LocationGate } from "@/components/location-gate";
import { ThemeToggle } from "@/components/theme-toggle";
import { Ltr } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useMyEmployee } from "@/lib/api/hooks";
import { useLogout, useSession } from "@/lib/api/session";
import type { Account } from "@/lib/api/types";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: LucideIcon };
type NavGroup = { label?: string; items: NavItem[] };

const home: NavItem = { href: "/", label: "Home", icon: House };

// Grouped like the old dashboard sidebar the team is used to: barbers, system, reports.
const adminNav: NavGroup[] = [
  { items: [home, { href: "/bookings", label: "Reservation dispatch", icon: CalendarDays }] },
  { label: "Barbers", items: [{ href: "/employees", label: "Barbers and working hours", icon: Scissors }, { href: "/bookings/new", label: "Book a barber", icon: CalendarPlus }, { href: "/locations", label: "Live location", icon: LocateFixed }] },
  { label: "System", items: [{ href: "/clients", label: "Clients", icon: Users }, { href: "/areas", label: "Areas", icon: MapPin }, { href: "/branches", label: "Branches", icon: Store }, { href: "/salon", label: "Salon work", icon: Coins }, { href: "/collections", label: "Barber collections", icon: Coins }, { href: "/travel", label: "Travel times", icon: Route }, { href: "/settings", label: "Settings", icon: Settings }] },
  { label: "Reports", items: [{ href: "/reports", label: "Reports", icon: ChartColumn }, { href: "/reports/salon", label: "Salon report", icon: ChartPie }, { href: "/reports/comprehensive", label: "Combined report", icon: ClipboardList }] },
];

const employeeNav: NavGroup[] = [
  { items: [home, { href: "/bookings", label: "My reservations", icon: CalendarDays }, { href: "/schedule", label: "My schedule", icon: CalendarClock }, { href: "/collections", label: "My collections", icon: Coins }, { href: "/reports", label: "My reports", icon: ChartColumn }, { href: "/profile", label: "My profile", icon: UserRound }] },
];

// The phone bar keeps the five places used most during the day.
const adminQuick: NavItem[] = [home, { href: "/bookings", label: "Reservations", icon: CalendarDays }, { href: "/employees", label: "Barbers", icon: Scissors }, { href: "/clients", label: "Clients", icon: Users }, { href: "/reports", label: "Reports", icon: ChartColumn }];
const employeeQuick: NavItem[] = employeeNav[0]!.items;

/** The single link that best matches the address, so a parent and its child page are never both highlighted. */
function activeHref(pathname: string, items: NavItem[]): string | undefined {
  return items
    .filter(item => item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

function NavLinks({ groups, pathname, onNavigate }: { groups: NavGroup[]; pathname: string; onNavigate?: () => void }) {
  const active = activeHref(pathname, groups.flatMap(group => group.items));
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group, index) => (
        <div key={group.label ?? index}>
          {group.label ? <p className="mb-1 px-3 text-xs font-semibold text-muted-foreground">{group.label}</p> : null}
          <ul className="flex flex-col gap-1">
            {group.items.map(item => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  {...(onNavigate ? { onClick: onNavigate } : {})}
                  aria-current={item.href === active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                    item.href === active && "bg-sidebar-accent text-sidebar-accent-foreground",
                  )}
                >
                  <item.icon className="size-[1.125rem]" aria-hidden />
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function AccountFooter({ account }: { account: Account }) {
  const logout = useLogout();
  const me = useMyEmployee(account.role === "employee");
  const name = account.role === "admin" ? "Administrator" : me.data?.displayName;
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <div className="flex items-center gap-3 px-1">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold text-secondary-foreground" aria-hidden>
          {account.role === "employee" && name ? name.trim().charAt(0) : <UserRound className="size-4" />}
        </span>
        <div className="min-w-0 text-sm leading-tight">
          <p className="truncate font-medium">{name ?? <Skeleton className="h-4 w-20" />}</p>
          <Ltr className="text-xs text-muted-foreground">{account.phone}</Ltr>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <ThemeToggle />
        <Button variant="ghost" size="sm" onClick={() => logout.mutate()} disabled={logout.isPending}>
          <LogOut aria-hidden />
          Log out
        </Button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const account = session.data?.account;

  useEffect(() => {
    if (session.data === null) router.replace(pathname && pathname !== "/" ? `/login?next=${encodeURIComponent(pathname)}` : "/login");
  }, [session.data, pathname, router]);

  if (!account) {
    return (
      <div className="grid min-h-dvh place-items-center" aria-busy="true">
        {session.isError ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-sm">Could not connect to the server.</p>
            <Button variant="outline" onClick={() => session.refetch()}>Retry</Button>
          </div>
        ) : <Wordmark className="animate-pulse opacity-60" />}
      </div>
    );
  }

  const groups = account.role === "admin" ? adminNav : employeeNav;
  const quick = account.role === "admin" ? adminQuick : employeeQuick;
  const quickActive = activeHref(pathname, quick);

  const layout = (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_1fr] print:block">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-5 border-e border-border bg-sidebar px-4 py-5 text-sidebar-foreground lg:flex" data-print-hidden>
        <Link href="/" className="px-2"><Wordmark /></Link>
        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto"><NavLinks groups={groups} pathname={pathname} /></nav>
        <AccountFooter account={account} />
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background/90 px-4 backdrop-blur lg:hidden" data-print-hidden>
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Menu"><Menu /></Button>
            </SheetTrigger>
            <SheetContent side="left" className="flex w-72 flex-col gap-6 bg-sidebar p-5">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SheetDescription className="sr-only">Navigation and account</SheetDescription>
              <Wordmark className="self-start px-2" />
              <nav aria-label="Main navigation" className="flex-1 overflow-y-auto"><NavLinks groups={groups} pathname={pathname} onNavigate={() => setMenuOpen(false)} /></nav>
              <AccountFooter account={account} />
            </SheetContent>
          </Sheet>
          <Link href="/"><Wordmark /></Link>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-24 sm:px-6 lg:px-10 lg:pt-10 lg:pb-12">{children}</main>

        <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" data-print-hidden>
          <ul className="grid" style={{ gridTemplateColumns: `repeat(${quick.length}, minmax(0, 1fr))` }}>
            {quick.map(item => {
              const active = item.href === quickActive;
              return (
                <li key={item.href}>
                  <Link href={item.href} aria-current={active ? "page" : undefined} className={cn("flex flex-col items-center gap-1 py-2 text-[0.6875rem] text-muted-foreground", active && "text-primary")}>
                    <item.icon className="size-5" aria-hidden />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
  // Barbers use the app only while sharing their live location with the administrator.
  return account.role === "employee" ? <LocationGate>{layout}</LocationGate> : layout;
}

/** Shows a clear message instead of an administrator page when an employee opens its address directly. */
export function AdminOnly({ children }: { children: ReactNode }) {
  const session = useSession();
  if (session.data?.account.role !== "admin") {
    return <p className="py-16 text-center text-sm text-muted-foreground">This page is available to administrators only.</p>;
  }
  return children;
}
