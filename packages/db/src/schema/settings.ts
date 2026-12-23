import { boolean, datetime, int, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { employees } from "./organization.js";

// System settings admins change in the dashboard: one row, id "main". No row means every setting has its default.
export const appSettings = mysqlTable("app_settings", {
  id: varchar("id", { length: 16 }).primaryKey(),
  // A client's WhatsApp cancellation this many hours or less before the reservation goes to staff; empty: always cancelled at once.
  lateCancellationHours: int("late_cancellation_hours"),
  // The visit length for a number of children with no row in visit_lengths, and what an extra service adds.
  defaultVisitMinutes: int("default_visit_minutes").notNull().default(60),
  extraServiceMinutes: int("extra_service_minutes").notNull().default(60),
  // The barber of every WhatsApp visit with an extra service; empty: any barber.
  extraServiceBarberId: varchar("extra_service_barber_id", { length: 36 }).references(() => employees.accountId, { onDelete: "set null" }),
  updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }).notNull(),
});

// How long a visit is for a number of children, in minutes, and what an extra service adds to it (empty: the single extra_service_minutes). autoApprove: a WhatsApp request with that many children
// becomes a reservation without staff, unless its area needs staff approval (used once the bot chooses the barber).
export const visitLengths = mysqlTable("visit_lengths", {
  children: int("children").primaryKey(),
  minutes: int("minutes").notNull(),
  autoApprove: boolean("auto_approve").notNull().default(false),
  extraMinutes: int("extra_minutes"),
});
