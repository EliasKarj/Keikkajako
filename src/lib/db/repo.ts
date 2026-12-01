// Data access used by API routes and the seed script. Takes a client as a parameter so the same
// code runs in Next.js (service role) and in a plain Node script.
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEMO_CLOCK_MIN, generateDemoData } from "@/lib/demo/generate";
import { buildMessages } from "@/lib/planner/messages";
import { checkMove } from "@/lib/planner/move";
import { planAbsence, planSignature, replanVisit } from "@/lib/planner/planner";
import { addDays, fmtDate, fmtTime, parseTime } from "@/lib/planner/time";
import type { Candidate, Plan, Visit } from "@/lib/planner/types";
import {
  cleanerFromRow,
  cleanerToRow,
  customerFromRow,
  customerToRow,
  historyFromRows,
  historyToRows,
  toPgTime,
  visitFromRow,
  visitToRow,
  type CleanerRow,
  type CustomerRow,
  type HistoryRow,
  type VisitRow,
} from "./mappers";

export const DEMO_USERS = {
  supervisor: { email: "tyonjohtaja@keikkajako.demo", password: "Keikkajako-demo-2026", role: "supervisor" as const, cleanerId: null },
  cleaner: { email: "sanna@keikkajako.demo", password: "Keikkajako-demo-2026", role: "cleaner" as const, cleanerId: "sanna" },
};

function check<T>(res: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return (res.data ?? []) as NonNullable<T>;
}

/** Everything the planner needs: the absence day plus two weeks ahead for rescheduling. */
export async function loadWorld(db: SupabaseClient, fromDate: string) {
  const [cleaners, customers, visits, history, absences] = await Promise.all([
    db.from("cleaners").select("*"),
    db.from("customers").select("*"),
    db
      .from("visits")
      .select("*")
      .gte("date", fromDate)
      .lte("date", addDays(fromDate, 14)),
    db.from("visit_history").select("*"),
    db.from("absences").select("cleaner_id, date").gte("date", fromDate).lte("date", addDays(fromDate, 14)),
  ]);
  return {
    cleaners: check(cleaners, "cleaners").map((r) => cleanerFromRow(r as CleanerRow)),
    customers: check(customers, "customers").map((r) => customerFromRow(r as CustomerRow)),
    visits: check(visits, "visits").map((r) => visitFromRow(r as VisitRow)),
    history: historyFromRows(check(history, "history") as HistoryRow[]),
    absences: (check(absences, "absences") as { cleaner_id: string; date: string }[]).map((a) => ({
      cleanerId: a.cleaner_id,
      date: a.date,
    })),
  };
}

export async function previewPlan(db: SupabaseClient, cleanerId: string, date: string): Promise<Plan> {
  const world = await loadWorld(db, date);
  return planAbsence({ date, absentCleanerId: cleanerId, nowMin: DEMO_CLOCK_MIN, ...world });
}

/**
 * Recomputes the plan from the current database state and writes it in one transaction.
 *
 * - Recomputing (instead of trusting a plan sent by the browser) means the client cannot smuggle
 *   in an assignment that breaks the rules.
 * - `expectedSignature` is the fingerprint of the plan the supervisor saw. If the data changed in
 *   between and the new plan differs, nothing is written and the fresh plan is returned (HTTP 409).
 * - The write itself is the SQL function apply_plan: a lock serialises concurrent accepts, and it
 *   fails if any visit has changed since it was read.
 */
export async function applyPlan(
  db: SupabaseClient,
  cleanerId: string,
  date: string,
  actor: string,
  expectedSignature: string | null,
  source: "ui" | "sms" | "webhook" = "ui",
) {
  const world = await loadWorld(db, date);
  const plan = planAbsence({ date, absentCleanerId: cleanerId, nowMin: DEMO_CLOCK_MIN, ...world });
  if (expectedSignature !== null && planSignature(plan) !== expectedSignature) {
    throw new StalePlanError(plan);
  }
  const { error } = await db.rpc("apply_plan", { p: buildApplyPayload(world, plan, cleanerId, date, actor, source) });
  if (error?.message.includes("plan_stale")) {
    throw new StalePlanError(
      planAbsence({ date, absentCleanerId: cleanerId, nowMin: DEMO_CLOCK_MIN, ...(await loadWorld(db, date)) }),
    );
  }
  if (error) throw new Error(`apply_plan: ${error.message}`);
  return { plan };
}

type World = Awaited<ReturnType<typeof loadWorld>>;

/** The JSON the SQL function apply_plan expects. Exported so the SQL can be tested with the real payload. */
export function buildApplyPayload(
  world: Pick<World, "visits" | "customers" | "cleaners">,
  plan: ReturnType<typeof planAbsence>,
  cleanerId: string,
  date: string,
  actor: string,
  source: "ui" | "sms" | "webhook" = "ui",
) {
  const byId = new Map(world.visits.map((v) => [v.id, v]));
  const updates = [
    ...plan.assignments.map((a) => {
      const v = byId.get(a.visitId)!;
      return {
        id: v.id,
        cleaner_id: a.chosen.cleanerId,
        date: v.date,
        start_time: toPgTime(a.chosen.newStartMin),
        status: "scheduled",
        needs_door_confirmation: a.chosen.needsDoorConfirmation,
        pending_consent: a.chosen.needsCleanerConsent,
        original_start_time: toPgTime(v.startMin),
      };
    }),
    ...plan.reschedules.map((r) => {
      const v = byId.get(r.visitId)!;
      return {
        id: v.id,
        // A proposal waits for the customer's answer, so it stays visible as a reschedule
        cleaner_id: r.proposal?.cleanerId ?? null,
        date: r.proposal?.date ?? v.date,
        start_time: toPgTime(r.proposal?.startMin ?? v.startMin),
        status: "needs_reschedule",
        needs_door_confirmation: false,
        original_start_time: toPgTime(v.startMin),
      };
    }),
  ];
  const messages = buildMessages(plan, world.visits, world.customers, world.cleaners);
  return {
    absent_cleaner_id: cleanerId,
    date,
    actor,
    source,
    summary: plan.summary,
    updates,
    messages: messages.map((m) => ({ visit_id: m.visitId, channel: m.channel, recipient: m.recipient, body: m.body })),
  };
}

/** The JSON the SQL function reset_demo expects. */
export function buildResetPayload(
  data: ReturnType<typeof generateDemoData>,
  profiles: { user_id: string; role: string; cleaner_id: string | null }[],
) {
  return {
    demo_date: data.demoDate,
    cleaners: data.cleaners.map(cleanerToRow),
    customers: data.customers.map(customerToRow),
    visits: data.visits.map(visitToRow),
    history: historyToRows(data.history),
    profiles,
  };
}

export class StalePlanError extends Error {
  constructor(public plan: ReturnType<typeof planAbsence>) {
    super("Tilanne muuttui ehdotuksen jälkeen. Tarkista päivitetty ehdotus ja hyväksy uudelleen.");
  }
}

export async function recordAbsence(
  db: SupabaseClient,
  cleanerId: string,
  date: string,
  source: "ui" | "webhook" | "sms",
  reason: string | null,
  actor: string,
) {
  const { data: cleaner, error } = await db.from("cleaners").select("id").eq("id", cleanerId).maybeSingle();
  if (error) throw new Error(`cleaner: ${error.message}`);
  if (!cleaner) throw new HttpError(404, `Tuntematon siivooja: ${cleanerId}`);
  // One absence per cleaner per day: a repeated SMS or webhook retry is not an error
  check(
    await db
      .from("absences")
      .upsert({ cleaner_id: cleanerId, date, source, reason }, { onConflict: "cleaner_id,date", ignoreDuplicates: true }),
    "absence",
  );
  check(
    await db.from("audit_log").insert({ actor, action: "absence_recorded", payload: { cleanerId, date, source } }),
    "audit",
  );
}

const PROGRESS_ERRORS: Record<string, string> = {
  already_in_progress: "Sinulla on jo keikka käynnissä. Merkitse se ensin valmiiksi.",
  invalid_transition: "Keikan tila on muuttunut. Päivitä näkymä.",
};

/**
 * Normal workflow: the cleaner starts or completes one of their own visits.
 * The rules (own visit only, one in progress at a time, valid order) live in the SQL function
 * set_visit_progress, so they hold however the function is called.
 */
export async function setVisitProgress(db: SupabaseClient, visitId: string, cleanerId: string, action: "start" | "complete") {
  const { error } = await db.rpc("set_visit_progress", { p_visit_id: visitId, p_cleaner_id: cleanerId, p_action: action });
  if (error) {
    const known = Object.keys(PROGRESS_ERRORS).find((k) => error.message.includes(k));
    if (known) throw new HttpError(409, PROGRESS_ERRORS[known]);
    throw new Error(`set_visit_progress: ${error.message}`);
  }
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Is there demo data for this day? Used to regenerate automatically when the data is stale. */
export async function hasDataFor(db: SupabaseClient, date: string) {
  const { count, error } = await db.from("visits").select("id", { count: "exact", head: true }).eq("date", date);
  // A failed query must not look like "no data": that would trigger a reset and wipe the demo
  if (error) throw new Error(`hasDataFor: ${error.message}`);
  return (count ?? 0) > 0;
}

/**
 * Wipes all demo data and regenerates it relative to `today`, in one transaction (SQL function
 * reset_demo). Makes sure the demo users exist first.
 *
 * With `onlyIfMissing`, nothing happens if the demo day already has data. The page uses this for
 * its automatic refresh, so two simultaneous page loads cannot reset over each other.
 */
export async function resetDemo(db: SupabaseClient, today: string, opts: { onlyIfMissing?: boolean } = {}) {
  const data = generateDemoData(today);

  // Demo users live in Supabase Auth, outside the transaction; creating them is idempotent
  const { data: list, error: listError } = await db.auth.admin.listUsers({ perPage: 100 });
  if (listError) throw new Error(`list users: ${listError.message}`);
  const profiles = [];
  for (const u of Object.values(DEMO_USERS)) {
    let user = list.users.find((x) => x.email === u.email);
    if (!user) {
      const created = await db.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true });
      if (created.error) throw new Error(`create user: ${created.error.message}`);
      user = created.data.user;
    }
    profiles.push({ user_id: user.id, role: u.role, cleaner_id: u.cleanerId });
  }

  const { data: done, error } = await db.rpc("reset_demo", {
    p: buildResetPayload(data, profiles),
    only_if_missing_date: opts.onlyIfMissing ? data.demoDate : null,
  });
  if (error) throw new Error(`reset_demo: ${error.message}`);
  return { demoDate: data.demoDate, visits: data.visits.length, customers: data.customers.length, reset: done as boolean };
}

/** YYYY-MM-DD in Finnish time, regardless of the server's time zone (Vercel runs in UTC). */
export function todayInHelsinki(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Helsinki" }).format(now);
}

// ---------------------------------------------------------------------------------------------
// Answers to proposals
// ---------------------------------------------------------------------------------------------

async function loadVisitRow(db: SupabaseClient, visitId: string): Promise<VisitRow> {
  const { data, error } = await db.from("visits").select("*").eq("id", visitId).maybeSingle();
  if (error) throw new Error(`visit: ${error.message}`);
  if (!data) throw new HttpError(404, "Keikkaa ei löydy");
  return data as VisitRow;
}

const expectOf = (r: VisitRow) => ({
  cleaner_id: r.cleaner_id,
  date: r.date,
  start_time: r.start_time,
  status: r.status,
  pending_consent: r.pending_consent ?? false,
});

/** The visit as it was originally agreed with the customer (before any substitute or move). */
const originalOf = (r: VisitRow): Visit => ({
  ...visitFromRow(r),
  cleanerId: r.original_cleaner_id,
  date: r.original_date ?? r.date,
  startMin: parseTime(r.original_start_time ?? r.start_time),
  status: "scheduled",
});

/** A one-visit plan, so the same message rules (buildMessages) apply to answers too. */
function miniPlan(absentCleanerId: string, date: string, part: Partial<Pick<Plan, "assignments" | "reschedules">>): Plan {
  return {
    absentCleanerId,
    date,
    assignments: part.assignments ?? [],
    reschedules: part.reschedules ?? [],
    summary: { affectedVisits: 1, revenueAtRisk: 0, revenueKept: 0, extraKm: 0, extraTravelMin: 0, extraCostEur: 0, doorConfirmations: 0, cleanerConsents: 0, reschedules: 0 },
  };
}

async function writeResponse(
  db: SupabaseClient,
  row: VisitRow,
  set: Record<string, unknown>,
  messages: { visitId: string; channel: string; recipient: string; body: string }[],
  actor: string,
  action: string,
) {
  const { error } = await db.rpc("respond_visit", {
    p: {
      visit_id: row.id,
      expect: expectOf(row),
      set: { add_declined: [], ...set },
      messages: messages.map((m) => ({ visit_id: m.visitId, channel: m.channel, recipient: m.recipient, body: m.body })),
      actor,
      action,
    },
  });
  if (error?.message.includes("plan_stale")) throw new HttpError(409, "Keikan tilanne muuttui. Päivitä näkymä ja yritä uudelleen.");
  if (error) throw new Error(`respond_visit: ${error.message}`);
}

/**
 * The substitute answers the request (K/E).
 * Yes: the visit is confirmed and the customer is told now.
 * No: another substitute is looked for on the same day (not anyone who already declined); if there
 * is none, the customer gets a proposal for a later day.
 */
export async function respondToConsent(
  db: SupabaseClient,
  visitId: string,
  accept: boolean,
  actor: string,
  onlyCleanerId?: string,
) {
  const row = await loadVisitRow(db, visitId);
  if (!row.pending_consent || !row.original_cleaner_id) throw new HttpError(409, "Keikka ei odota sijaisen vastausta.");
  if (onlyCleanerId && row.cleaner_id !== onlyCleanerId) throw new HttpError(403, "Ei oma keikka");

  const original = originalOf(row);
  const world = await loadWorld(db, original.date);
  const absent = row.original_cleaner_id;
  const current = visitFromRow(row);

  if (accept) {
    // Tell the customer now: same rules as when the plan was accepted, minus the question
    const chosen: Candidate = {
      cleanerId: row.cleaner_id!,
      newStartMin: current.startMin,
      delayMin: current.startMin - original.startMin,
      extraKm: 0,
      extraCostEur: 0,
      extraTravelMin: 0,
      needsDoorConfirmation: row.needs_door_confirmation,
      needsCleanerConsent: false,
      dayExtensionMin: 0,
      totalCost: 0,
      lines: [],
    };
    const msgs = buildMessages(
      miniPlan(absent, original.date, { assignments: [{ visitId, chosen, alternatives: [] }] }),
      [original],
      world.customers,
      world.cleaners,
    ).filter((m) => m.channel !== "internal");
    await writeResponse(db, row, { ...expectOf(row), pending_consent: false, needs_door_confirmation: row.needs_door_confirmation }, msgs, actor, "consent_accepted");
    return { result: "confirmed" as const };
  }

  const r = replanVisit({
    date: original.date,
    absentCleanerId: absent,
    ...world,
    visits: world.visits.filter((v) => v.id !== visitId),
    nowMin: DEMO_CLOCK_MIN,
    visit: original,
    excludeCleanerIds: [...(row.declined_by ?? []), row.cleaner_id!],
  });
  const plan = r.assignment
    ? miniPlan(absent, original.date, { assignments: [{ visitId, chosen: r.assignment, alternatives: [] }] })
    : miniPlan(absent, original.date, { reschedules: [{ visitId, reasons: r.reasons, proposal: r.proposal }] });
  const msgs = buildMessages(plan, [original], world.customers, world.cleaners);
  const set = r.assignment
    ? {
        cleaner_id: r.assignment.cleanerId,
        date: original.date,
        start_time: toPgTime(r.assignment.newStartMin),
        status: "scheduled",
        pending_consent: r.assignment.needsCleanerConsent,
        needs_door_confirmation: r.assignment.needsDoorConfirmation,
      }
    : {
        cleaner_id: r.proposal?.cleanerId ?? null,
        date: r.proposal?.date ?? original.date,
        start_time: toPgTime(r.proposal?.startMin ?? original.startMin),
        status: "needs_reschedule",
        pending_consent: false,
        needs_door_confirmation: false,
      };
  await writeResponse(db, row, { ...set, add_declined: [row.cleaner_id] }, msgs, actor, "consent_declined");
  return { result: r.assignment ? ("new_substitute" as const) : ("rescheduled" as const), cleanerId: r.assignment?.cleanerId ?? r.proposal?.cleanerId ?? null };
}

/**
 * The customer answers a proposed new time.
 * Yes: the visit is booked; the cleaner is told.
 * No: the next free slot after the declined day is proposed (or "we will call you" if none).
 */
export type CustomerAction = "accept" | "decline" | "retry" | "cancel";

export async function respondToCustomer(db: SupabaseClient, visitId: string, action: CustomerAction | boolean, actor: string) {
  if (typeof action === "boolean") action = action ? "accept" : "decline";
  const row = await loadVisitRow(db, visitId);
  if (row.status !== "needs_reschedule") throw new HttpError(409, "Keikka ei odota uutta aikaa. Päivitä näkymä.");
  const hasProposal = Boolean(row.cleaner_id);
  if ((action === "accept" || action === "decline") && !hasProposal) {
    throw new HttpError(409, "Keikalle ei ole ehdotettua aikaa. Etsi aika uudelleen tai peru keikka.");
  }
  const world = await loadWorld(db, row.date);
  const customer = world.customers.find((c) => c.id === row.customer_id)!;
  const current = visitFromRow(row);
  const original = originalOf(row);

  // The customer does not want a new time (or one cannot be agreed): cancel and confirm it
  if (action === "cancel") {
    const msgs = [
      {
        visitId,
        channel: customer.notifyPreference === "email" ? "email" : "sms",
        recipient: customer.name,
        body: `Hei! Vahvistamme, että siivouksesi ${fmtDate(original.date)} klo ${fmtTime(original.startMin)} on peruttu. Terveisin, Keikkajako (demo)`,
      },
    ];
    await writeResponse(db, row, { cleaner_id: null, date: row.date, start_time: row.start_time, status: "unassigned", pending_consent: false, needs_door_confirmation: false }, msgs, actor, "visit_cancelled");
    return { result: "cancelled" as const };
  }

  if (action === "accept") {
    const cleaner = world.cleaners.find((c) => c.id === row.cleaner_id)!;
    const msgs = [
      {
        visitId,
        channel: "internal",
        recipient: cleaner.name,
        body: `Uusi keikka ${fmtDate(current.date)} klo ${fmtTime(current.startMin)}: ${customer.name}, ${customer.district}, ${current.durationMin} min. Asiakas hyväksyi siirron.`,
      },
    ];
    await writeResponse(db, row, { ...expectOf(row), status: "scheduled", pending_consent: false, needs_door_confirmation: false }, msgs, actor, "reschedule_accepted");
    return { result: "booked" as const };
  }

  // decline: the next slot after the declined day; retry (no slot found earlier): search again
  // from the original day, since schedules may have freed up since
  const searchWorld = action === "retry" ? await loadWorld(db, original.date) : world;
  const r = replanVisit({
    date: original.date,
    absentCleanerId: row.original_cleaner_id ?? "",
    ...searchWorld,
    visits: searchWorld.visits.filter((v) => v.id !== visitId),
    visit: original,
    rescheduleAfter: action === "retry" ? original.date : row.date,
  });
  const msgs = buildMessages(
    miniPlan(row.original_cleaner_id ?? "", original.date, { reschedules: [{ visitId, reasons: [], proposal: r.proposal }] }),
    [original],
    world.customers,
    world.cleaners,
  );
  await writeResponse(
    db,
    row,
    {
      cleaner_id: r.proposal?.cleanerId ?? null,
      date: r.proposal?.date ?? row.date,
      start_time: toPgTime(r.proposal?.startMin ?? original.startMin),
      status: "needs_reschedule",
      pending_consent: false,
      needs_door_confirmation: false,
    },
    msgs,
    actor,
    action === "retry" ? "reschedule_retried" : "reschedule_declined",
  );
  return { result: r.proposal ? ("new_proposal" as const) : ("no_slot" as const) };
}

// ---------------------------------------------------------------------------------------------
// Manual moves (the supervisor drags a visit on the board)
// ---------------------------------------------------------------------------------------------

/**
 * Moves one visit to another cleaner and/or time on the same day.
 * - `from` is where the supervisor saw the visit. If it has moved since, nothing is written (409).
 * - The rules are checked again here with the same function the browser used for the preview;
 *   a blocked move is refused (422). Warnings were shown and accepted in the confirmation dialog.
 * - Writing uses respond_visit: the row is only updated if it is still exactly as loaded, and the
 *   messages and the audit row go in the same transaction.
 */
export async function moveVisit(
  db: SupabaseClient,
  visitId: string,
  to: { cleanerId: string; startMin: number },
  from: { cleanerId: string | null; startMin: number },
  actor: string,
  today: string,
  /** The supervisor has confirmed the cleaner agreed (needed when the move lengthens their day) */
  cleanerAgreed = false,
) {
  const row = await loadVisitRow(db, visitId);
  if (row.cleaner_id !== from.cleanerId || parseTime(row.start_time) !== from.startMin) {
    throw new HttpError(409, "Keikka on siirtynyt sillä välin. Päivitä näkymä ja yritä uudelleen.");
  }
  if (row.pending_consent) throw new HttpError(422, "Keikka odottaa sijaisen vastausta, joten sitä ei voi siirtää nyt");

  const world = await loadWorld(db, row.date);
  const check = checkMove({
    visit: visitFromRow(row),
    toCleanerId: to.cleanerId,
    toStartMin: to.startMin,
    cleaners: world.cleaners,
    customers: world.customers,
    visits: world.visits,
    absences: world.absences,
    nowMin: row.date === today ? DEMO_CLOCK_MIN : undefined,
  });
  if (check.blockers.length) throw new HttpError(422, check.blockers.join(". "));
  if (!check.changed) return { moved: false, messages: [], warnings: [] };
  if (check.agreementNeeded && !cleanerAgreed) {
    throw new HttpError(422, `${check.agreementNeeded}. Sovi siirrosta ensin siivoojan kanssa.`);
  }

  await writeResponse(
    db,
    row,
    {
      cleaner_id: to.cleanerId,
      date: row.date,
      start_time: toPgTime(to.startMin),
      status: "scheduled",
      pending_consent: false,
      // A door confirmation was about a substitute arriving late; the customer now gets the new time instead
      needs_door_confirmation: false,
    },
    check.messages,
    actor,
    "visit_moved",
  );
  return { moved: true, messages: check.messages, warnings: check.warnings };
}

