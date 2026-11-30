import type { VisitRow } from "@/lib/db/mappers";
import { visitFromRow } from "@/lib/db/mappers";
import { parseTime } from "@/lib/planner/time";
import type { Visit } from "@/lib/planner/types";

/** A visit plus what the UI needs to explain a change. */
export interface VisitView extends Visit {
  originalCleanerId: string | null;
  originalStartMin: number | null;
  needsDoorConfirmation: boolean;
  /** Clock time ("10.42") when the cleaner started / completed the visit */
  startedAt: string | null;
  completedAt: string | null;
  /** The substitute has been asked and has not answered yet */
  pendingConsent: boolean;
}

/** ISO timestamp -> "10.42" in Finnish time */
export const clockFi = (iso: string | null | undefined) =>
  iso
    ? new Intl.DateTimeFormat("fi-FI", { timeZone: "Europe/Helsinki", hour: "numeric", minute: "2-digit" }).format(new Date(iso))
    : null;

export const visitViewFromRow = (r: VisitRow): VisitView => ({
  ...visitFromRow(r),
  originalCleanerId: r.original_cleaner_id,
  originalStartMin: r.original_start_time ? parseTime(r.original_start_time) : null,
  needsDoorConfirmation: r.needs_door_confirmation,
  startedAt: clockFi(r.started_at),
  completedAt: clockFi(r.completed_at),
  pendingConsent: r.pending_consent ?? false,
});

export interface OutboxView {
  id: string;
  visit_id: string | null;
  channel: "sms" | "email" | "internal";
  recipient: string;
  body: string;
  created_at: string;
}

export const eur = (n: number) =>
  n.toLocaleString("fi-FI", { style: "currency", currency: "EUR", maximumFractionDigits: n % 1 === 0 ? 0 : 2 });

export const fmtNumber = (n: number, decimals = 1) =>
  n.toLocaleString("fi-FI", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
