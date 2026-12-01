import { travelMin } from "./geo";
import { allergyConflict } from "./planner";
import { buildMoveMessages, type OutgoingMessage } from "./messages";
import { fmtTime, isoWeekday } from "./time";
import { DEFAULT_CONFIG, type Cleaner, type Customer, type PlannerConfig, type Visit } from "./types";

export interface MoveInput {
  visit: Visit;
  toCleanerId: string;
  toStartMin: number;
  cleaners: Cleaner[];
  customers: Customer[];
  /** Visits of at least the target day */
  visits: Visit[];
  absences: { cleanerId: string; date: string }[];
  /** Current time when the visit is today; earlier start times are refused */
  nowMin?: number;
  config?: PlannerConfig;
}

export interface MoveCheck {
  /** Reasons the move cannot be made at all */
  blockers: string[];
  /** Things the supervisor should know, but may accept */
  warnings: string[];
  messages: OutgoingMessage[];
  /** False when the visit was dropped where it already is */
  changed: boolean;
  /**
   * Why the cleaner must agree first, or null. Same rule as the substitute planner: a move that
   * goes outside the cleaner's shift or makes their agreed day longer needs their consent. In a
   * manual move the supervisor confirms they have agreed it (usually by phone) before saving.
   */
  agreementNeeded: string | null;
}

/**
 * Checks a manual move made by the supervisor (drag on the board) before it is confirmed.
 * The same function runs in the browser (instant preview) and on the server (the real check).
 *
 * Hard rules block the move; soft problems are only warnings, because the supervisor may know
 * something the system does not (the cleaner agreed to start earlier, the customer is flexible).
 */
export function checkMove(input: MoveInput): MoveCheck {
  const { visit, toCleanerId, toStartMin } = input;
  const cfg = input.config ?? DEFAULT_CONFIG;
  const customers = new Map(input.customers.map((c) => [c.id, c]));
  const cleaner = input.cleaners.find((c) => c.id === toCleanerId);
  const customer = customers.get(visit.customerId)!;
  const blockers: string[] = [];
  const warnings: string[] = [];

  const changed = visit.cleanerId !== toCleanerId || visit.startMin !== toStartMin;
  if (!changed) return { blockers, warnings, messages: [], changed, agreementNeeded: null };

  if (!cleaner) return { blockers: ["Siivoojaa ei löydy"], warnings, messages: [], changed, agreementNeeded: null };
  if (visit.status !== "scheduled") {
    blockers.push("Valmista, käynnissä olevaa tai siirtoehdotuksena olevaa keikkaa ei voi siirtää");
  }
  if (input.absences.some((a) => a.cleanerId === toCleanerId && a.date === visit.date)) {
    blockers.push(`${cleaner.name} on sairaana tänä päivänä`);
  }
  if (!cleaner.workDays.includes(isoWeekday(visit.date))) {
    blockers.push(`${cleaner.name} ei ole työvuorossa tänä päivänä`);
  }
  if (input.nowMin !== undefined && toStartMin < input.nowMin) {
    blockers.push(`Aika klo ${fmtTime(toStartMin)} on jo mennyt`);
  }

  const end = toStartMin + visit.durationMin;
  // The target cleaner's other visits that day. Done and proposed visits also hold their slot.
  const schedule = input.visits
    .filter((v) => v.id !== visit.id && v.cleanerId === toCleanerId && v.date === visit.date && v.status !== "unassigned")
    .sort((a, b) => a.startMin - b.startMin);

  for (const other of schedule) {
    if (other.startMin < end && toStartMin < other.startMin + other.durationMin) {
      const name = customers.get(other.customerId)?.name ?? "toinen keikka";
      blockers.push(`Menisi päällekkäin keikan ${name} (klo ${fmtTime(other.startMin)}) kanssa`);
    }
  }

  const prev = [...schedule].reverse().find((v) => v.startMin + v.durationMin <= toStartMin) ?? null;
  const next = schedule.find((v) => v.startMin >= end) ?? null;
  const prevCustomer = prev ? customers.get(prev.customerId)! : null;
  const nextCustomer = next ? customers.get(next.customerId)! : null;

  const allergy = allergyConflict(customer, prevCustomer, nextCustomer);
  if (allergy) blockers.push(allergy);

  if (prev && prevCustomer) {
    const arrival = prev.startMin + prev.durationMin + travelMin(prevCustomer, customer, cfg);
    if (arrival > toStartMin) {
      warnings.push(`Ehtii edelliseltä keikalta perille vasta klo ${fmtTime(arrival)}`);
    }
  }
  if (next && nextCustomer && end + travelMin(customer, nextCustomer, cfg) > next.startMin) {
    warnings.push(`Ei ehdi ajoissa seuraavaan kohteeseen (${nextCustomer.name} klo ${fmtTime(next.startMin)})`);
  }
  if (toStartMin < cleaner.shiftStartMin || end > cleaner.shiftEndMin) {
    warnings.push(
      `Menee työvuoron (${fmtTime(cleaner.shiftStartMin)}–${fmtTime(cleaner.shiftEndMin)}) ulkopuolelle, sovi siivoojan kanssa`,
    );
  }

  // The cleaner's agreed day: from their first to their last visit, counting this visit where it
  // is now if it is already theirs. With nothing booked, the whole visit is new work for them.
  const agreed = input.visits.filter(
    (v) => v.cleanerId === toCleanerId && v.date === visit.date && v.status !== "unassigned",
  );
  const dayStart = agreed.length ? Math.min(...agreed.map((v) => v.startMin)) : null;
  const dayEnd = agreed.length ? Math.max(...agreed.map((v) => v.startMin + v.durationMin)) : null;
  const extensionMin =
    dayStart === null || dayEnd === null
      ? visit.durationMin
      : Math.max(0, dayStart - toStartMin) + Math.max(0, end - dayEnd);
  const outsideShift = toStartMin < cleaner.shiftStartMin || end > cleaner.shiftEndMin;
  const agreementNeeded = outsideShift
    ? `${cleaner.name}: siirto menee työvuoron ulkopuolelle`
    : extensionMin > 0
      ? `${cleaner.name}: sovittu työpäivä pitenee ${(extensionMin / 60).toLocaleString("fi-FI", { maximumFractionDigits: 1 })} h`
      : null;

  const oldCleaner = input.cleaners.find((c) => c.id === visit.cleanerId) ?? null;
  const oldCleanerAbsent =
    oldCleaner !== null && input.absences.some((a) => a.cleanerId === oldCleaner.id && a.date === visit.date);

  return {
    blockers,
    warnings,
    messages: buildMoveMessages({
      visit,
      customer,
      toCleaner: cleaner,
      toStartMin,
      oldCleaner: oldCleanerAbsent ? null : oldCleaner,
    }),
    changed,
    agreementNeeded,
  };
}
