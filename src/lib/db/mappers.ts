// Conversions between database rows (snake_case, time strings) and planner domain types.
import { parseTime } from "@/lib/planner/time";
import type { Cleaner, Customer, Visit, VisitHistory } from "@/lib/planner/types";

export interface CleanerRow {
  id: string;
  name: string;
  home_lat: number;
  home_lng: number;
  work_days: number[];
  shift_start: string;
  shift_end: string;
}

export interface CustomerRow {
  id: string;
  name: string;
  district: string;
  lat: number;
  lng: number;
  access: Customer["access"];
  has_pets: boolean;
  pet_allergy: boolean;
  regular_cleaner_id: string | null;
  notify_preference: Customer["notifyPreference"];
}

export interface VisitRow {
  id: string;
  customer_id: string;
  cleaner_id: string | null;
  date: string;
  start_time: string;
  duration_min: number;
  price: number | string;
  type: Visit["type"];
  status: Visit["status"];
  original_cleaner_id: string | null;
  original_start_time: string | null;
  original_date?: string | null;
  needs_door_confirmation: boolean;
  updated_at?: string;
  started_at?: string | null;
  completed_at?: string | null;
  pending_consent?: boolean;
  declined_by?: string[];
}

export interface HistoryRow {
  cleaner_id: string;
  customer_id: string;
  visit_count: number;
}

/** 570 -> "09:30" for a Postgres time column */
export const toPgTime = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export const cleanerToRow = (c: Cleaner): CleanerRow => ({
  id: c.id,
  name: c.name,
  home_lat: c.home.lat,
  home_lng: c.home.lng,
  work_days: c.workDays,
  shift_start: toPgTime(c.shiftStartMin),
  shift_end: toPgTime(c.shiftEndMin),
});

export const cleanerFromRow = (r: CleanerRow): Cleaner => ({
  id: r.id,
  name: r.name,
  home: { lat: r.home_lat, lng: r.home_lng },
  workDays: r.work_days,
  shiftStartMin: parseTime(r.shift_start),
  shiftEndMin: parseTime(r.shift_end),
});

export const customerToRow = (c: Customer): CustomerRow => ({
  id: c.id,
  name: c.name,
  district: c.district,
  lat: c.lat,
  lng: c.lng,
  access: c.access,
  has_pets: c.hasPets,
  pet_allergy: c.petAllergy,
  regular_cleaner_id: c.regularCleanerId,
  notify_preference: c.notifyPreference,
});

export const customerFromRow = (r: CustomerRow): Customer => ({
  id: r.id,
  name: r.name,
  district: r.district,
  lat: r.lat,
  lng: r.lng,
  access: r.access,
  hasPets: r.has_pets,
  petAllergy: r.pet_allergy,
  regularCleanerId: r.regular_cleaner_id,
  notifyPreference: r.notify_preference,
});

export const visitToRow = (v: Visit): VisitRow => ({
  id: v.id,
  customer_id: v.customerId,
  cleaner_id: v.cleanerId,
  date: v.date,
  start_time: toPgTime(v.startMin),
  duration_min: v.durationMin,
  price: v.price,
  type: v.type,
  status: v.status,
  original_cleaner_id: null,
  original_start_time: null,
  original_date: null,
  needs_door_confirmation: false,
  updated_at: new Date().toISOString(),
  pending_consent: false,
  declined_by: [],
});

export const visitFromRow = (r: VisitRow): Visit => ({
  id: r.id,
  customerId: r.customer_id,
  cleanerId: r.cleaner_id,
  date: r.date,
  startMin: parseTime(r.start_time),
  durationMin: r.duration_min,
  price: Number(r.price),
  type: r.type,
  status: r.status,
});

export const historyToRows = (h: VisitHistory): HistoryRow[] =>
  Object.entries(h).map(([key, visit_count]) => {
    const [cleaner_id, customer_id] = key.split(":");
    return { cleaner_id, customer_id, visit_count };
  });

export const historyFromRows = (rows: HistoryRow[]): VisitHistory =>
  Object.fromEntries(rows.map((r) => [`${r.cleaner_id}:${r.customer_id}`, r.visit_count]));
