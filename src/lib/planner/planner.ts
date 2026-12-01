import { roadKm, driveMin, travelMin } from "./geo";
import { addDays, fmtTime, isoWeekday } from "./time";
import {
  DEFAULT_CONFIG,
  type Assignment,
  type Candidate,
  type Cleaner,
  type Customer,
  type GeoPoint,
  type Plan,
  type PlannerConfig,
  type Rejection,
  type RescheduleProposal,
  type ScoreLine,
  type Visit,
  type VisitHistory,
} from "./types";

export interface PlannerInput {
  date: string;
  absentCleanerId: string;
  cleaners: Cleaner[];
  customers: Customer[];
  /** All known visits: the absence day plus following days (used for rescheduling). */
  visits: Visit[];
  history: VisitHistory;
  /**
   * Current time on the absence day, minutes from midnight. Nobody can leave before it, so visits
   * that can no longer be reached are proposed for another day. Omit to ignore the clock.
   */
  nowMin?: number;
  /** All recorded absences. A cleaner absent on a day is never a candidate on that day. */
  absences?: { cleanerId: string; date: string }[];
  config?: PlannerConfig;
  /** How many working days ahead to look for a reschedule slot */
  rescheduleHorizonDays?: number;
}

interface Ctx {
  cfg: PlannerConfig;
  customers: Map<string, Customer>;
  history: VisitHistory;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A cleaner's visits on one day, sorted by start time.
 * Reschedule proposals still waiting for the customer's answer count as booked: the slot has
 * been offered, so it must not be offered or given to anyone else.
 */
function scheduleFor(visits: Visit[], cleanerId: string, date: string): Visit[] {
  return visits
    .filter((v) => v.cleanerId === cleanerId && v.date === date)
    .sort((a, b) => a.startMin - b.startMin);
}

const absentOn = (input: PlannerInput, date: string) =>
  new Set([
    ...(input.absences ?? []).filter((a) => a.date === date).map((a) => a.cleanerId),
    ...(date === input.date ? [input.absentCleanerId] : []),
  ]);

/**
 * Hard rule: an allergic household must not get a cleaner arriving straight from a pet home.
 * Shared by the planner and manual moves, so both always apply the same rule.
 */
export function allergyConflict(customer: Customer, prev: Customer | null, next: Customer | null): string | null {
  if (customer.petAllergy && prev?.hasPets) return `Tulisi suoraan lemmikkitaloudesta (${prev.name}) allergikon kotiin`;
  if (customer.hasPets && next?.petAllergy) return `Seuraava kohde (${next.name}) on allergikkokoti`;
  return null;
}

/**
 * Can `cleaner` take `visit` given their existing `schedule` that day?
 * Returns a scored candidate, or a rejection with a human-readable reason.
 */
export function evaluateCandidate(
  visit: Visit,
  cleaner: Cleaner,
  schedule: Visit[],
  ctx: Ctx,
  opts: { allowDelay: boolean; nowMin?: number } = { allowDelay: true },
): Candidate | Rejection {
  const { cfg, customers } = ctx;
  const customer = customers.get(visit.customerId)!;
  const reject = (reason: string): Rejection => ({ cleanerId: cleaner.id, reason });

  if (!cleaner.workDays.includes(isoWeekday(visit.date))) {
    return reject("Ei työvuorossa tänä päivänä");
  }

  const prev = [...schedule].reverse().find((v) => v.startMin < visit.startMin) ?? null;
  const next = schedule.find((v) => v.startMin >= visit.startMin) ?? null;
  const prevCustomer = prev ? customers.get(prev.customerId)! : null;
  const nextCustomer = next ? customers.get(next.customerId)! : null;

  const allergy = allergyConflict(customer, prevCustomer, nextCustomer);
  if (allergy) return reject(allergy);

  const prevLoc: GeoPoint = prevCustomer ?? cleaner.home;
  const nextLoc: GeoPoint = nextCustomer ?? cleaner.home;
  const prevEnd = prev ? prev.startMin + prev.durationMin : cleaner.shiftStartMin;
  const travelIn = travelMin(prevLoc, customer, cfg);
  // Between visits: leave when the previous one ends (but not before "now").
  // First visit of the day: the commute happens before the shift, so the cleaner can be there at
  // the start of the shift, as long as there is still time to travel from now.
  const arrival = prev
    ? Math.max(prevEnd, opts.nowMin ?? 0) + travelIn
    : Math.max(cleaner.shiftStartMin, (opts.nowMin ?? -Infinity) + travelIn);
  const newStartMin = Math.max(visit.startMin, arrival);
  const delayMin = newStartMin - visit.startMin;

  if (delayMin > 0 && !opts.allowDelay) {
    return reject(`Ehtisi vasta klo ${fmtTime(newStartMin)}`);
  }
  if (delayMin > cfg.maxDelayMin) {
    return reject(`Ehtisi vasta klo ${fmtTime(newStartMin)} (+${delayMin} min)`);
  }

  const end = newStartMin + visit.durationMin;
  if (next && end + travelMin(customer, nextLoc, cfg) > next.startMin) {
    return reject(
      `Ei ehtisi seuraavaan kohteeseen (${nextCustomer!.name} klo ${fmtTime(next.startMin)})`,
    );
  }
  if (!next && end > cleaner.shiftEndMin) {
    return reject(`Työvuoro päättyy klo ${fmtTime(cleaner.shiftEndMin)}`);
  }

  // Extra driving compared with the route the cleaner would drive anyway (prev -> next).
  const extraKm = Math.max(
    0,
    roadKm(prevLoc, customer, cfg) + roadKm(customer, nextLoc, cfg) - roadKm(prevLoc, nextLoc, cfg),
  );
  const extraTravelMin = Math.round(driveMin(extraKm, cfg) + cfg.arrivalOverheadMin);

  const lines: ScoreLine[] = [
    { label: `Lisäajoa ${extraKm.toFixed(1)} km (km-korvaus)`, eur: extraKm * cfg.mileageEurPerKm, kind: "cost" },
    {
      label: `Ajoaikaa ${extraTravelMin} min (työaikakustannus)`,
      eur: (extraTravelMin / 60) * cfg.labourEurPerHour,
      kind: "cost",
    },
  ];

  const needsDoorConfirmation =
    customer.access === "customer_opens" && delayMin > cfg.doorConfirmThresholdMin;
  if (delayMin > 0) {
    lines.push({
      label: needsDoorConfirmation
        ? `Myöhästyy ${delayMin} min → varmista oven avaus asiakkaalta`
        : `Myöhästyy ${delayMin} min`,
      eur: delayMin * cfg.delayPenaltyEurPerMin,
      kind: "weight",
    });
  }

  // The cleaner's planned day is from their first to their last agreed visit. Going outside it
  // needs their consent. With nothing booked, the whole visit is outside the planned day.
  const newEnd = newStartMin + visit.durationMin;
  const dayStart = schedule.length ? schedule[0].startMin : null;
  const dayEnd = schedule.length ? Math.max(...schedule.map((v) => v.startMin + v.durationMin)) : null;
  const dayExtensionMin =
    dayStart === null || dayEnd === null
      ? visit.durationMin
      : Math.max(0, dayStart - newStartMin) + Math.max(0, newEnd - dayEnd);
  const needsCleanerConsent = dayExtensionMin > 0;
  if (needsCleanerConsent) {
    lines.push({
      label: `Päivä pitenee ${(dayExtensionMin / 60).toLocaleString("fi-FI", { maximumFractionDigits: 1 })} h → kysy siivoojalta`,
      eur: (dayExtensionMin / 60) * cfg.dayExtensionEurPerHour,
      kind: "weight",
    });
  }

  // Waiting time: how much idle time this visit adds to (or removes from) the cleaner's day
  const travelOut = next ? travelMin(customer, nextLoc, cfg) : 0;
  const idleBefore = prev ? newStartMin - arrival : 0;
  const idleAfter = next ? next.startMin - (newEnd + travelOut) : 0;
  const idleBeforeInsert = prev && next ? next.startMin - (prevEnd + travelMin(prevLoc, nextLoc, cfg)) : 0;
  const idleDelta = idleBefore + idleAfter - idleBeforeInsert;
  if (Math.abs(idleDelta) >= 15) {
    lines.push({
      label:
        idleDelta > 0
          ? `Odotusta keikkojen välissä +${idleDelta} min`
          : `Täyttää tyhjän välin (odotus −${-idleDelta} min)`,
      eur: (idleDelta / 60) * cfg.idleEurPerHour,
      kind: "weight",
    });
  }

  const previousVisits = ctx.history[`${cleaner.id}:${customer.id}`] ?? 0;
  if (previousVisits > 0) {
    lines.push({
      label: `Tuntee asiakkaan (${previousVisits} aiempaa käyntiä)`,
      eur: -ctx.cfg.familiarityBonusEur,
      kind: "weight",
    });
  }
  if (customer.regularCleanerId === cleaner.id) {
    lines.push({ label: "Asiakkaan vakiosiivooja", eur: -ctx.cfg.regularCleanerBonusEur, kind: "weight" });
  }

  const roundedLines = lines.map((l) => ({ ...l, eur: round2(l.eur) }));
  return {
    cleanerId: cleaner.id,
    newStartMin,
    delayMin,
    extraKm: round2(extraKm),
    extraCostEur: round2(roundedLines.filter((l) => l.kind === "cost").reduce((s, l) => s + l.eur, 0)),
    extraTravelMin,
    needsDoorConfirmation,
    needsCleanerConsent,
    dayExtensionMin,
    totalCost: round2(roundedLines.reduce((s, l) => s + l.eur, 0)),
    lines: roundedLines,
  };
}

const isCandidate = (r: Candidate | Rejection): r is Candidate => "totalCost" in r;

function rankCandidates(
  visit: Visit,
  cleaners: Cleaner[],
  schedules: Map<string, Visit[]>,
  ctx: Ctx,
  opts?: { allowDelay: boolean; nowMin?: number },
) {
  const results = cleaners.map((c) =>
    evaluateCandidate(visit, c, schedules.get(c.id) ?? [], ctx, opts),
  );
  const candidates = results.filter(isCandidate).sort((a, b) => a.totalCost - b.totalCost);
  const rejections = results.filter((r): r is Rejection => !isCandidate(r));
  return { candidates, rejections };
}

function insertSorted(list: Visit[], v: Visit) {
  list.push(v);
  list.sort((a, b) => a.startMin - b.startMin);
}

/**
 * Look for a slot on following working days at the original time; prefer the regular cleaner.
 * `booked` holds the schedules of later days and is updated in place, so two proposals made in
 * the same plan cannot land on the same slot.
 */
function findRescheduleSlot(
  visit: Visit,
  input: PlannerInput,
  ctx: Ctx,
  booked: Map<string, Map<string, Visit[]>>,
): RescheduleProposal["proposal"] {
  const horizon = input.rescheduleHorizonDays ?? 5;
  let date = visit.date;
  let checked = 0;
  while (checked < horizon) {
    date = addDays(date, 1);
    if (isoWeekday(date) > 5) continue;
    checked++;
    if (!booked.has(date)) {
      booked.set(date, new Map(input.cleaners.map((c) => [c.id, scheduleFor(input.visits, c.id, date)])));
    }
    const schedules = booked.get(date)!;
    const absent = absentOn(input, date);
    // The original absence is for one day only, so the regular cleaner is a candidate again
    const candidatesForDay = input.cleaners.filter((c) => !absent.has(c.id));
    const moved: Visit = { ...visit, date };
    const { candidates } = rankCandidates(moved, candidatesForDay, schedules, ctx, { allowDelay: false });
    if (candidates.length > 0) {
      const best = candidates[0];
      insertSorted(schedules.get(best.cleanerId)!, { ...moved, cleanerId: best.cleanerId });
      return { date, startMin: visit.startMin, cleanerId: best.cleanerId };
    }
  }
  return null;
}

/**
 * Re-plan one day after a cleaner calls in sick.
 *
 * Greedy, hardest-first: on each round, the affected visit with the fewest feasible substitutes
 * is assigned first (to its cheapest candidate), because visits with many options can still be
 * placed later. Schedules are updated after every assignment, so later choices see earlier ones
 * and two visits can never be given the same overlapping slot.
 */
export function planAbsence(input: PlannerInput): Plan {
  const cfg = input.config ?? DEFAULT_CONFIG;
  const ctx: Ctx = {
    cfg,
    customers: new Map(input.customers.map((c) => [c.id, c])),
    history: input.history,
  };

  const affected = input.visits
    .filter(
      (v) =>
        v.date === input.date &&
        v.cleanerId === input.absentCleanerId &&
        v.status === "scheduled",
    )
    .sort((a, b) => a.startMin - b.startMin);

  const absentToday = absentOn(input, input.date);
  const available = input.cleaners.filter((c) => !absentToday.has(c.id));
  const laterDays = new Map<string, Map<string, Visit[]>>();
  const schedules = new Map(
    available.map((c) => [c.id, scheduleFor(input.visits, c.id, input.date)]),
  );

  const assignments: Assignment[] = [];
  const reschedules: RescheduleProposal[] = [];
  let remaining = [...affected];

  while (remaining.length > 0) {
    const ranked = remaining.map((v) => ({
      v,
      ...rankCandidates(v, available, schedules, ctx, { allowDelay: true, nowMin: input.nowMin }),
    }));
    ranked.sort(
      (a, b) => a.candidates.length - b.candidates.length || a.v.startMin - b.v.startMin,
    );
    const hardest = ranked[0];
    remaining = remaining.filter((v) => v.id !== hardest.v.id);

    if (hardest.candidates.length === 0) {
      reschedules.push({
        visitId: hardest.v.id,
        reasons: hardest.rejections,
        proposal: findRescheduleSlot(hardest.v, input, ctx, laterDays),
      });
      continue;
    }

    const [chosen, ...alternatives] = hardest.candidates;
    insertSorted(schedules.get(chosen.cleanerId)!, {
      ...hardest.v,
      cleanerId: chosen.cleanerId,
      startMin: chosen.newStartMin,
    });
    assignments.push({ visitId: hardest.v.id, chosen, alternatives });
  }

  assignments.sort((a, b) => a.chosen.newStartMin - b.chosen.newStartMin);

  const priceOf = (id: string) => affected.find((v) => v.id === id)!.price;
  const sum = (xs: number[]) => round2(xs.reduce((s, x) => s + x, 0));

  return {
    absentCleanerId: input.absentCleanerId,
    date: input.date,
    assignments,
    reschedules,
    summary: {
      affectedVisits: affected.length,
      revenueAtRisk: sum(affected.map((v) => v.price)),
      revenueKept: sum(assignments.map((a) => priceOf(a.visitId))),
      extraKm: sum(assignments.map((a) => a.chosen.extraKm)),
      extraTravelMin: assignments.reduce((s, a) => s + a.chosen.extraTravelMin, 0),
      extraCostEur: sum(assignments.map((a) => a.chosen.extraCostEur)),
      doorConfirmations: assignments.filter((a) => a.chosen.needsDoorConfirmation).length,
      cleanerConsents: assignments.filter((a) => a.chosen.needsCleanerConsent).length,
      reschedules: reschedules.length,
    },
  };
}

/**
 * A stable fingerprint of what a plan would do. The browser sends back the fingerprint of the plan
 * the supervisor saw; if the recomputed plan differs, the accept is refused instead of silently
 * writing something else.
 */
export function planSignature(plan: Plan): string {
  const a = plan.assignments.map((x) => `${x.visitId}>${x.chosen.cleanerId}@${x.chosen.newStartMin}`);
  const r = plan.reschedules.map(
    (x) => `${x.visitId}>${x.proposal ? `${x.proposal.cleanerId}@${x.proposal.date}/${x.proposal.startMin}` : "none"}`,
  );
  return [...a, ...r].sort().join("|");
}

export interface ReplanResult {
  /** A new substitute on the original day, or null */
  assignment: Candidate | null;
  /** If no substitute: a slot on a later day, or null (agree a time with the customer) */
  proposal: RescheduleProposal["proposal"];
  reasons: Rejection[];
}

/**
 * Re-plan ONE visit after someone said no.
 *
 * - The substitute declined (`excludeCleanerIds`): look for another substitute on the original day,
 *   otherwise propose a later day.
 * - The customer declined a proposed day (`rescheduleAfter`): propose the next slot after it.
 *
 * `input.visits` must be the current state WITHOUT the visit being re-planned, and `visit` must
 * carry the originally agreed date and start time.
 */
export function replanVisit(
  input: PlannerInput & { visit: Visit; excludeCleanerIds?: string[]; rescheduleAfter?: string },
): ReplanResult {
  const cfg = input.config ?? DEFAULT_CONFIG;
  const ctx: Ctx = { cfg, customers: new Map(input.customers.map((c) => [c.id, c])), history: input.history };
  const exclude = new Set(input.excludeCleanerIds ?? []);
  const booked = new Map<string, Map<string, Visit[]>>();

  if (!input.rescheduleAfter) {
    const absent = absentOn(input, input.visit.date);
    const available = input.cleaners.filter((c) => !absent.has(c.id) && !exclude.has(c.id));
    const schedules = new Map(available.map((c) => [c.id, scheduleFor(input.visits, c.id, input.visit.date)]));
    const { candidates, rejections } = rankCandidates(input.visit, available, schedules, ctx, {
      allowDelay: true,
      nowMin: input.nowMin,
    });
    if (candidates.length > 0) return { assignment: candidates[0], proposal: null, reasons: [] };
    return { assignment: null, proposal: findRescheduleSlot(input.visit, input, ctx, booked), reasons: rejections };
  }

  // Search days after the declined one, at the originally agreed time
  const from: Visit = { ...input.visit, date: input.rescheduleAfter };
  return { assignment: null, proposal: findRescheduleSlot(from, input, ctx, booked), reasons: [] };
}
