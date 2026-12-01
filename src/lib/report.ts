import { isoWeek, isoWeekday, addDays } from "@/lib/planner/time";
import type { Plan } from "@/lib/planner/types";

/**
 * Weekly summary of sick calls and substitute arrangements, built from the audit log.
 *
 * Every accepted plan writes an audit row with the plan's summary (revenue kept, real extra cost,
 * reschedules), and every later answer writes its own row. The report adds these up for one ISO
 * week. Euro figures are as accepted: if a substitute later declines and someone else takes the
 * visit, the count of declines shows it, but the euros are not recalculated.
 */

export interface AuditRow {
  action: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface SubstitutionReport {
  /** Monday and Friday of the reported week, YYYY-MM-DD */
  weekStart: string;
  weekEnd: string;
  week: number;
  sickCalls: number;
  affectedVisits: number;
  coveredSameDay: number;
  rescheduled: number;
  /** Value of the visits that were covered on the same day */
  revenueKept: number;
  revenueAtRisk: number;
  /** Real money: mileage and paid travel time of the substitutes */
  extraCostEur: number;
  extraKm: number;
  extraTravelMin: number;
  doorConfirmations: number;
  cleanerConsents: number;
  /** What happened after the plans were accepted */
  consentsDeclined: number;
  reschedulesAccepted: number;
  cancelled: number;
  manualMoves: number;
  /** One line per accepted plan, for the CSV export */
  plans: { date: string; cleanerId: string; summary: Plan["summary"] }[];
}

/** ISO timestamp -> YYYY-MM-DD in Finnish time */
export const helsinkiDate = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(iso),
  );

const mondayOf = (date: string) => addDays(date, 1 - isoWeekday(date));

const round2 = (n: number) => Math.round(n * 100) / 100;

export function substitutionReport(rows: AuditRow[], date: string): SubstitutionReport {
  const weekStart = mondayOf(date);
  const weekEnd = addDays(weekStart, 4);
  const inWeek = (d: string) => d >= weekStart && d <= addDays(weekStart, 6);

  const r: SubstitutionReport = {
    weekStart,
    weekEnd,
    week: isoWeek(date),
    sickCalls: 0,
    affectedVisits: 0,
    coveredSameDay: 0,
    rescheduled: 0,
    revenueKept: 0,
    revenueAtRisk: 0,
    extraCostEur: 0,
    extraKm: 0,
    extraTravelMin: 0,
    doorConfirmations: 0,
    cleanerConsents: 0,
    consentsDeclined: 0,
    reschedulesAccepted: 0,
    cancelled: 0,
    manualMoves: 0,
    plans: [],
  };

  for (const row of rows) {
    if (row.action === "plan_applied") {
      // An accepted plan belongs to the day of the sick call, not to the moment it was accepted
      const date = typeof row.payload.date === "string" ? row.payload.date : helsinkiDate(row.created_at);
      const s = row.payload.summary as Plan["summary"] | undefined;
      if (!inWeek(date) || !s) continue;
      r.sickCalls++;
      r.affectedVisits += s.affectedVisits;
      r.rescheduled += s.reschedules;
      r.coveredSameDay += s.affectedVisits - s.reschedules;
      r.revenueKept += s.revenueKept;
      r.revenueAtRisk += s.revenueAtRisk;
      r.extraCostEur += s.extraCostEur;
      r.extraKm += s.extraKm;
      r.extraTravelMin += s.extraTravelMin;
      r.doorConfirmations += s.doorConfirmations;
      r.cleanerConsents += s.cleanerConsents;
      r.plans.push({ date, cleanerId: String(row.payload.cleanerId ?? ""), summary: s });
      continue;
    }
    if (!inWeek(helsinkiDate(row.created_at))) continue;
    if (row.action === "consent_declined") r.consentsDeclined++;
    else if (row.action === "reschedule_accepted") r.reschedulesAccepted++;
    else if (row.action === "visit_cancelled") r.cancelled++;
    else if (row.action === "visit_moved") r.manualMoves++;
  }

  r.revenueKept = round2(r.revenueKept);
  r.revenueAtRisk = round2(r.revenueAtRisk);
  r.extraCostEur = round2(r.extraCostEur);
  r.extraKm = round2(r.extraKm);
  r.plans.sort((a, b) => a.date.localeCompare(b.date));
  return r;
}

/** Real extra cost as a share of the revenue kept, or null when nothing was kept. */
export const costShare = (r: SubstitutionReport) => (r.revenueKept > 0 ? r.extraCostEur / r.revenueKept : null);

/**
 * CSV for a spreadsheet: one row per accepted plan. Semicolons and decimal commas, because that is
 * what Excel expects in a Finnish locale.
 */
export function reportCsv(r: SubstitutionReport, cleanerName: (id: string) => string): string {
  const num = (n: number) => String(round2(n)).replace(".", ",");
  const header = [
    "Päivä",
    "Sairastunut",
    "Keikkoja",
    "Sijaisella samana päivänä",
    "Siirtyi",
    "Liikevaihto säilyi (€)",
    "Liikevaihto vaarassa (€)",
    "Lisäkulu (€)",
    "Lisäajo (km)",
    "Lisäajo (min)",
  ];
  const lines = r.plans.map((p) =>
    [
      p.date,
      cleanerName(p.cleanerId),
      p.summary.affectedVisits,
      p.summary.affectedVisits - p.summary.reschedules,
      p.summary.reschedules,
      num(p.summary.revenueKept),
      num(p.summary.revenueAtRisk),
      num(p.summary.extraCostEur),
      num(p.summary.extraKm),
      p.summary.extraTravelMin,
    ].join(";"),
  );
  return [header.join(";"), ...lines].join("\r\n");
}
