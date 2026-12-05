import { check, datetime, foreignKey, int, mysqlTable, primaryKey, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";
import { areas } from "./areas.js";
import { branches, employees } from "./organization.js";

// Travel settings admins edit in the dashboard. Nothing is required: a missing row means 0 minutes or no governorate.
export const governorates = mysqlTable("governorates", {
  id: varchar("id", { length: 36 }).primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
  updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }).notNull(),
}, table => [uniqueIndex("governorates_name_unique").on(table.name)]);

// Travel minutes between two governorates, the same both ways: stored once with governorateA <= governorateB.
export const governorateTravel = mysqlTable("governorate_travel", {
  governorateA: varchar("governorate_a", { length: 36 }).notNull(),
  governorateB: varchar("governorate_b", { length: 36 }).notNull(),
  minutes: int("minutes").notNull(),
}, table => [
  primaryKey({ name: "governorate_travel_pk", columns: [table.governorateA, table.governorateB] }),
  check("governorate_travel_order", sql`${table.governorateA} <= ${table.governorateB}`),
  foreignKey({ name: "governorate_travel_a_fk", columns: [table.governorateA], foreignColumns: [governorates.id] }).onDelete("cascade"),
  foreignKey({ name: "governorate_travel_b_fk", columns: [table.governorateB], foreignColumns: [governorates.id] }).onDelete("cascade"),
]);

// Which governorate an area or a branch is in.
export const areaGovernorates = mysqlTable("area_governorates", {
  areaId: varchar("area_id", { length: 36 }).primaryKey(),
  governorateId: varchar("governorate_id", { length: 36 }).notNull(),
}, table => [
  foreignKey({ name: "area_governorate_area_fk", columns: [table.areaId], foreignColumns: [areas.id] }).onDelete("cascade"),
  foreignKey({ name: "area_governorate_governorate_fk", columns: [table.governorateId], foreignColumns: [governorates.id] }).onDelete("cascade"),
]);
export const branchGovernorates = mysqlTable("branch_governorates", {
  branchId: varchar("branch_id", { length: 36 }).primaryKey(),
  governorateId: varchar("governorate_id", { length: 36 }).notNull(),
}, table => [
  foreignKey({ name: "branch_governorate_branch_fk", columns: [table.branchId], foreignColumns: [branches.id] }).onDelete("cascade"),
  foreignKey({ name: "branch_governorate_governorate_fk", columns: [table.governorateId], foreignColumns: [governorates.id] }).onDelete("cascade"),
]);

// Travel minutes between two areas, checked before the governorate table; stored once with areaA < areaB.
export const areaTravel = mysqlTable("area_travel", {
  areaA: varchar("area_a", { length: 36 }).notNull(),
  areaB: varchar("area_b", { length: 36 }).notNull(),
  minutes: int("minutes").notNull(),
}, table => [
  primaryKey({ name: "area_travel_pk", columns: [table.areaA, table.areaB] }),
  check("area_travel_order", sql`${table.areaA} < ${table.areaB}`),
  foreignKey({ name: "area_travel_a_fk", columns: [table.areaA], foreignColumns: [areas.id] }).onDelete("cascade"),
  foreignKey({ name: "area_travel_b_fk", columns: [table.areaB], foreignColumns: [areas.id] }).onDelete("cascade"),
]);

// Where a barber's first reservation of the day is counted from: an area or a branch (not both). No row: the first trip is 0.
export const barberBases = mysqlTable("barber_bases", {
  employeeId: varchar("employee_id", { length: 36 }).primaryKey(),
  areaId: varchar("area_id", { length: 36 }),
  branchId: varchar("branch_id", { length: 36 }),
}, table => [
  check("barber_base_one_place", sql`(${table.areaId} IS NULL) <> (${table.branchId} IS NULL)`),
  foreignKey({ name: "barber_base_employee_fk", columns: [table.employeeId], foreignColumns: [employees.accountId] }).onDelete("cascade"),
  foreignKey({ name: "barber_base_area_fk", columns: [table.areaId], foreignColumns: [areas.id] }).onDelete("cascade"),
  foreignKey({ name: "barber_base_branch_fk", columns: [table.branchId], foreignColumns: [branches.id] }).onDelete("cascade"),
]);
