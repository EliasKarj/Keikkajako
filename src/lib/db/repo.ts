// Data access used by API routes and the seed script. Takes a client as a parameter so the same
// code runs in Next.js (service role) and in a plain Node script.
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateDemoData } from "@/lib/demo/generate";
import { buildMessages } from "@/lib/planner/messages";
import { planAbsence } from "@/lib/planner/planner";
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
  const [cleaners, customers, visits, history] = await Promise.all([
    db.from("cleaners").select("*"),
    db.from("customers").select("*"),
    db
      .from("visits")
      .select("*")
      .gte("date", fromDate)
      .lte("date", addDays(fromDate, 14)),
    db.from("visit_history").select("*"),
  ]);
  return {
    cleaners: check(cleaners, "cleaners").map((r) => cleanerFromRow(r as CleanerRow)),
    customers: check(customers, "customers").map((r) => customerFromRow(r as CustomerRow)),
    visits: check(visits, "visits").map((r) => visitFromRow(r as VisitRow)),
    history: historyFromRows(check(history, "history") as HistoryRow[]),
  };
}

export async function previewPlan(db: SupabaseClient, cleanerId: string, date: string): Promise<Plan> {
  const world = await loadWorld(db, date);
  return planAbsence({ date, absentCleanerId: cleanerId, ...world });
}

/**
 * Recomputes the plan from the current database state and writes it.
 * Recomputing (instead of trusting a plan sent by the browser) means the client cannot
 * smuggle in an assignment that breaks the rules, and the plan is never stale.
 */
export async function applyPlan(db: SupabaseClient, cleanerId: string, date: string, actor: string) {
  const world = await loadWorld(db, date);
  const plan = planAbsence({ date, absentCleanerId: cleanerId, ...world });
  const byId = new Map(world.visits.map((v) => [v.id, v]));

  for (const a of plan.assignments) {
    const v = byId.get(a.visitId)!;
    check(
      await db
        .from("visits")
        .update({
          cleaner_id: a.chosen.cleanerId,
          start_time: toPgTime(a.chosen.newStartMin),
          original_cleaner_id: v.cleanerId,
          original_start_time: toPgTime(v.startMin),
          needs_door_confirmation: a.chosen.needsDoorConfirmation,
          updated_at: new Date().toISOString(),
        })
        .eq("id", v.id),
      "update visit",
    );
  }
  for (const r of plan.reschedules) {
    const v = byId.get(r.visitId)!;
    check(
      await db
        .from("visits")
        .update(
          r.proposal
            ? {
                date: r.proposal.date,
                start_time: toPgTime(r.proposal.startMin),
                cleaner_id: r.proposal.cleanerId,
                // Proposal only: the customer still has to accept, so it stays visible as a reschedule
                status: "needs_reschedule",
                original_cleaner_id: v.cleanerId,
                original_start_time: toPgTime(v.startMin),
                updated_at: new Date().toISOString(),
              }
            : {
                cleaner_id: null,
                status: "needs_reschedule",
                original_cleaner_id: v.cleanerId,
                updated_at: new Date().toISOString(),
              },
        )
        .eq("id", v.id),
      "reschedule visit",
    );
  }

  const messages = buildMessages(plan, world.visits, world.customers, world.cleaners);
  if (messages.length > 0) {
    check(
      await db.from("outbox").insert(
        messages.map((m) => ({ visit_id: m.visitId, channel: m.channel, recipient: m.recipient, body: m.body })),
      ),
      "outbox",
    );
  }
  check(
    await db.from("audit_log").insert({
      actor,
      action: "plan_applied",
      payload: { cleanerId, date, summary: plan.summary },
    }),
    "audit",
  );
  return { plan, messages };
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
  check(await db.from("absences").insert({ cleaner_id: cleanerId, date, source, reason }), "absence");
  check(
    await db.from("audit_log").insert({ actor, action: "absence_recorded", payload: { cleanerId, date, source } }),
    "audit",
  );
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
  const { count } = await db.from("visits").select("id", { count: "exact", head: true }).eq("date", date);
  return (count ?? 0) > 0;
}

/** Wipes all demo data and regenerates it relative to `today`. Also makes sure the demo users exist. */
export async function resetDemo(db: SupabaseClient, today: string) {
  const data = generateDemoData(today);

  // Delete children before parents (foreign keys)
  check(await db.from("outbox").delete().not("id", "is", null), "wipe outbox");
  check(await db.from("audit_log").delete().not("id", "is", null), "wipe audit");
  check(await db.from("absences").delete().not("id", "is", null), "wipe absences");
  check(await db.from("visit_history").delete().neq("cleaner_id", ""), "wipe history");
  check(await db.from("visits").delete().neq("id", ""), "wipe visits");
  check(await db.from("customers").delete().neq("id", ""), "wipe customers");
  check(await db.from("profiles").delete().not("user_id", "is", null), "wipe profiles");
  check(await db.from("cleaners").delete().neq("id", ""), "wipe cleaners");

  check(await db.from("cleaners").insert(data.cleaners.map(cleanerToRow)), "insert cleaners");
  check(await db.from("customers").insert(data.customers.map(customerToRow)), "insert customers");
  check(await db.from("visits").insert(data.visits.map(visitToRow)), "insert visits");
  check(await db.from("visit_history").insert(historyToRows(data.history)), "insert history");

  // Demo users
  const { data: list } = await db.auth.admin.listUsers({ perPage: 100 });
  for (const u of Object.values(DEMO_USERS)) {
    let user = list?.users.find((x) => x.email === u.email);
    if (!user) {
      const created = await db.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true });
      if (created.error) throw new Error(`create user: ${created.error.message}`);
      user = created.data.user;
    }
    check(
      await db.from("profiles").insert({ user_id: user!.id, role: u.role, cleaner_id: u.cleanerId }),
      "insert profile",
    );
  }

  check(
    await db.from("audit_log").insert({ actor: "system", action: "demo_reset", payload: { demoDate: data.demoDate } }),
    "audit",
  );
  return { demoDate: data.demoDate, visits: data.visits.length, customers: data.customers.length };
}

/** YYYY-MM-DD in Finnish time, regardless of the server's time zone (Vercel runs in UTC). */
export function todayInHelsinki(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Helsinki" }).format(now);
}
