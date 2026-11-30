// Data access used by API routes and the seed script. Takes a client as a parameter so the same
// code runs in Next.js (service role) and in a plain Node script.
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEMO_CLOCK_MIN, generateDemoData } from "@/lib/demo/generate";
import { buildMessages } from "@/lib/planner/messages";
import { planAbsence, planSignature } from "@/lib/planner/planner";
import { addDays } from "@/lib/planner/time";
import type { Plan } from "@/lib/planner/types";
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
