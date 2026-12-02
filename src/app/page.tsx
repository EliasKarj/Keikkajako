import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cleanerFromRow, customerFromRow, type CleanerRow, type CustomerRow, type VisitRow } from "@/lib/db/mappers";
import { hasDataFor, resetDemo, todayInHelsinki } from "@/lib/db/repo";
import { pickDemoDate } from "@/lib/demo/generate";
import { addDays } from "@/lib/planner/time";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUserClient, getSession } from "@/lib/supabase/server";
import type { AuditRow } from "@/lib/report";
import { visitViewFromRow, type OutboxView } from "@/lib/view";
import Dashboard from "./dashboard";

async function SupervisorPageContent() {
  // Request-time page: "today" must be read per request, not frozen at build time
  await connection();
  const session = await getSession("supervisor");
  if (!session) redirect("/login");

  const today = todayInHelsinki();
  const date = pickDemoDate(today);

  // Demo data is generated relative to "today". If it was generated on an earlier day,
  // regenerate so the reviewer always lands on a working scenario.
  if (!(await hasDataFor(createAdminClient(), date))) {
    await resetDemo(createAdminClient(), today, { onlyIfMissing: true });
  }

  // Everything below is read as the logged-in user, so RLS applies.
  const db = await createUserClient("supervisor");
  const [cleaners, customers, visits, outbox, absences, audit] = await Promise.all([
    db.from("cleaners").select("*").order("name"),
    db.from("customers").select("*"),
    db.from("visits").select("*").gte("date", date).lte("date", addDays(date, 14)),
    db.from("outbox").select("*").order("created_at", { ascending: false }).limit(40),
    db.from("absences").select("cleaner_id").eq("date", date),
    // Weekly report: accepted plans and what happened after them (lib/report.ts)
    db
      .from("audit_log")
      .select("action, payload, created_at")
      .in("action", ["plan_applied", "consent_declined", "reschedule_accepted", "visit_cancelled", "visit_moved"])
      .gte("created_at", `${addDays(date, -7)}T00:00:00Z`)
      .order("created_at")
      .limit(1000),
  ]);

  // A failed query must not look like an empty day: show the error page instead
  const failed = [cleaners, customers, visits, outbox, absences, audit].find((r) => r.error);
  if (failed?.error) throw new Error(`Tietojen haku epäonnistui: ${failed.error.message}`);

  return (
    <Dashboard
      date={date}
      today={today}
      cleaners={(cleaners.data ?? []).map((r) => cleanerFromRow(r as CleanerRow))}
      customers={(customers.data ?? []).map((r) => customerFromRow(r as CustomerRow))}
      visits={(visits.data ?? []).map((r) => visitViewFromRow(r as VisitRow))}
      outbox={(outbox.data ?? []) as OutboxView[]}
      absentIds={[...new Set((absences.data ?? []).map((a) => a.cleaner_id as string))]}
      auditLog={(audit.data ?? []) as AuditRow[]}
    />
  );
}

export default function SupervisorPage() {
  return (
    <Suspense fallback={<p className="p-8 text-muted">Ladataan…</p>}>
      <SupervisorPageContent />
    </Suspense>
  );
}
