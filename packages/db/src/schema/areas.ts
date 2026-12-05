import { boolean, datetime, mysqlTable, uniqueIndex, varchar } from "drizzle-orm/mysql-core";

export const areas = mysqlTable("areas", {
  id: varchar("id", { length: 36 }).primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  enabled: boolean("enabled").notNull().default(true),
  // WhatsApp requests in this area always wait for staff, even when their number of children is auto-approved.
  staffApproval: boolean("staff_approval").notNull().default(false),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
  updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }).notNull(),
}, table => [uniqueIndex("areas_name_unique").on(table.name)]);
