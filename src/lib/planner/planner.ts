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

/** A cleaner's visits on one day, sorted by start time. */
function scheduleFor(visits: Visit[], cleanerId: string, date: string): Visit[] {
  return visits
    .filter(
      (v) =>
        v.cleanerId === cleanerId && v.date === date && v.status !== "needs_reschedule",
    )
    .sort((a, b) => a.startMin - b.startMin);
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
  opts: { allowDelay: boolean } = { allowDelay: true },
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

  // Hard rule: an allergic household must not get a cleaner arriving straight from a pet home.
  if (customer.petAllergy && prevCustomer?.hasPets) {
    return reject(`Tulisi suoraan lemmikkitaloudesta (${prevCustomer.name}) allergikon kotiin`);
  }
  if (customer.hasPets && nextCustomer?.petAllergy) {
    return reject(`Seuraava kohde (${nextCustomer.name}) on allergikkokoti`);
  }

  const prevLoc: GeoPoint = prevCustomer ?? cleaner.home;
  const nextLoc: GeoPoint = nextCustomer ?? cleaner.home;
  const prevEnd = prev ? prev.startMin + prev.durationMin : cleaner.shiftStartMin;

  const arrival = prevEnd + travelMin(prevLoc, customer, cfg);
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
    { label: `Lisäajoa ${extraKm.toFixed(1)} km (km-korvaus)`, eur: extraKm * cfg.mileageEurPerKm },
    {
      label: `Ajoaikaa ${extraTravelMin} min (työaikakustannus)`,
      eur: (extraTravelMin / 60) * cfg.labourEurPerHour,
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
    });
  }

  const previousVisits = ctx.history[`${cleaner.id}:${customer.id}`] ?? 0;
  if (previousVisits > 0) {
    lines.push({
      label: `Tuntee asiakkaan (${previousVisits} aiempaa käyntiä)`,
      eur: -ctx.cfg.familiarityBonusEur,
    });
  }
  if (customer.regularCleanerId === cleaner.id) {
    lines.push({ label: "Asiakkaan vakiosiivooja", eur: -ctx.cfg.regularCleanerBonusEur });
  }

  const roundedLines = lines.map((l) => ({ ...l, eur: round2(l.eur) }));
  return {
    cleanerId: cleaner.id,
    newStartMin,
    delayMin,
    extraKm: round2(extraKm),
    extraTravelMin,
    needsDoorConfirmation,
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
  opts?: { allowDelay: boolean },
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

/** Look for a slot on following working days at the original time; prefer the regular cleaner. */
function findRescheduleSlot(
  visit: Visit,
  input: PlannerInput,
  ctx: Ctx,
): RescheduleProposal["proposal"] {
  const horizon = input.rescheduleHorizonDays ?? 5;
  let date = visit.date;
  let checked = 0;
  while (checked < horizon) {
    date = addDays(date, 1);
    if (isoWeekday(date) > 5) continue;
    checked++;
    const schedules = new Map(input.cleaners.map((c) => [c.id, scheduleFor(input.visits, c.id, date)]));
    const moved: Visit = { ...visit, date };
    // The absence is for one day only, so the regular cleaner is a candidate again.
    const { candidates } = rankCandidates(moved, input.cleaners, schedules, ctx, { allowDelay: false });
    if (candidates.length > 0) {
      return { date, startMin: visit.startMin, cleanerId: candidates[0].cleanerId };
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

  const available = input.cleaners.filter((c) => c.id !== input.absentCleanerId);
  const schedules = new Map(
    available.map((c) => [c.id, scheduleFor(input.visits, c.id, input.date)]),
  );

  const assignments: Assignment[] = [];
  const reschedules: RescheduleProposal[] = [];
  let remaining = [...affected];

  while (remaining.length > 0) {
    const ranked = remaining.map((v) => ({ v, ...rankCandidates(v, available, schedules, ctx) }));
    ranked.sort(
      (a, b) => a.candidates.length - b.candidates.length || a.v.startMin - b.v.startMin,
    );
    const hardest = ranked[0];
    remaining = remaining.filter((v) => v.id !== hardest.v.id);

    if (hardest.candidates.length === 0) {
      reschedules.push({
        visitId: hardest.v.id,
        reasons: hardest.rejections,
        proposal: findRescheduleSlot(hardest.v, input, ctx),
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
      extraCostEur: sum(
        assignments.map(
          (a) =>
            a.chosen.extraKm * cfg.mileageEurPerKm +
            (a.chosen.extraTravelMin / 60) * cfg.labourEurPerHour,
        ),
      ),
      doorConfirmations: assignments.filter((a) => a.chosen.needsDoorConfirmation).length,
      reschedules: reschedules.length,
    },
  };
}
