import { datetime, int, mysqlTable, varchar } from "drizzle-orm/mysql-core";

// System settings admins change in the dashboard: one row, id "main". No row means every setting is empty.
export const appSettings = mysqlTable("app_settings", {
  id: varchar("id", { length: 16 }).primaryKey(),
  // A client's WhatsApp cancellation this many hours or less before the reservation goes to staff; empty: always cancelled at once.
  lateCancellationHours: int("late_cancellation_hours"),
  updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }).notNull(),
});
