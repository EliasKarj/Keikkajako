// Runs the real migrations in an in-memory Postgres (PGlite) and calls the SQL functions with the
// same payloads the server sends. Verifies atomic writes, stale-plan detection and RLS.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { generateDemoData } from "@/lib/demo/generate";
import { planAbsence } from "@/lib/planner/planner";
import { buildApplyPayload, buildResetPayload } from "./repo";

const SUPERVISOR = "00000000-0000-0000-0000-000000000001";
const SANNA = "00000000-0000-0000-0000-000000000002";
const TODAY = "2026-12-03";

// Minimal stand-ins for what Supabase provides: auth schema, auth.uid(), roles, realtime publication
const SUPABASE_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  create role anon; create role authenticated;
  create publication supabase_realtime;
`;

async function freshDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const dir = path.resolve(__dirname, "../../../supabase/migrations");
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(path.join(dir, f), "utf8"));
  await db.exec(`insert into auth.users values ('${SUPERVISOR}'), ('${SANNA}');
    grant usage on schema public to authenticated; grant select on all tables in schema public to authenticated;`);
  return db;
}

const data = generateDemoData(TODAY);
const profiles = [
  { user_id: SUPERVISOR, role: "supervisor", cleaner_id: null },
  { user_id: SANNA, role: "cleaner", cleaner_id: "sanna" },
];
const plan = planAbsence({ date: data.demoDate, absentCleanerId: "liisa", ...data });
const applyPayload = () => buildApplyPayload(data, plan, "liisa", data.demoDate, "test");

const count = async (db: PGlite, sql: string) => ((await db.query<{ n: number }>(`select count(*)::int as n ${sql}`)).rows[0].n);

describe("SQL functions (PGlite)", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await freshDb();
    await db.query("select reset_demo($1, null)", [buildResetPayload(data, profiles)]);
  });

  it("reset_demo loads the demo data", async () => {
    expect(await count(db, "from visits")).toBe(data.visits.length);
    expect(await count(db, "from profiles")).toBe(2);
  });

  it("reset_demo with only_if_missing_date does nothing when the day already has data", async () => {
    await db.query("update visits set start_time = '07:00' where id = $1", [data.visits[0].id]);
    const r = await db.query<{ done: boolean }>("select reset_demo($1, $2::date) as done", [buildResetPayload(data, profiles), data.demoDate]);
    expect(r.rows[0].done).toBe(false);
    expect(await count(db, "from visits where start_time = '07:00'")).toBe(1);
  });

  it("apply_plan writes visits, absence, messages and audit in one go", async () => {
    await db.query("select apply_plan($1)", [applyPayload()]);
    expect(await count(db, `from visits where date = '${data.demoDate}' and cleaner_id = 'liisa' and status = 'scheduled'`)).toBe(0);
    expect(await count(db, "from visits where original_cleaner_id = 'liisa'")).toBe(3);
    expect(await count(db, "from absences where cleaner_id = 'liisa'")).toBe(1);
    expect(await count(db, "from outbox")).toBe(applyPayload().messages.length);
    expect(await count(db, "from audit_log where action = 'plan_applied'")).toBe(1);
  });

  it("a second accept of the same plan fails and writes nothing (no duplicate messages)", async () => {
    await db.query("select apply_plan($1)", [applyPayload()]);
    await expect(db.query("select apply_plan($1)", [applyPayload()])).rejects.toThrow(/plan_stale/);
    expect(await count(db, "from outbox")).toBe(applyPayload().messages.length);
  });

  it("a plan computed from stale data is rejected as a whole", async () => {
    // Someone moved one of Liisa's visits after the plan was computed
    await db.query("update visits set start_time = '09:00' where id = $1", [plan.assignments[0].visitId]);
    await expect(db.query("select apply_plan($1)", [applyPayload()])).rejects.toThrow(/plan_stale/);
    expect(await count(db, "from visits where original_cleaner_id is not null")).toBe(0);
    expect(await count(db, "from outbox")).toBe(0);
  });

  it("one absence per cleaner per day", async () => {
    await db.query(`insert into absences (cleaner_id, date, source) values ('liisa', '${data.demoDate}', 'sms')`);
    await expect(
      db.query(`insert into absences (cleaner_id, date, source) values ('liisa', '${data.demoDate}', 'ui')`),
    ).rejects.toThrow(/absences_once/);
  });

  it("RLS: a cleaner sees only their own visits and only their own cleaner row", async () => {
    await db.exec(`set role authenticated; set app.uid = '${SANNA}';`);
    const own = await count(db, "from visits");
    const others = await count(db, "from visits where cleaner_id <> 'sanna'");
    const cleanerRows = await count(db, "from cleaners");
    await db.exec("reset role;");
    expect(own).toBeGreaterThan(0);
    expect(others).toBe(0);
    expect(cleanerRows).toBe(1);
  });

  it("RLS: only the server can call the write functions", async () => {
    await db.exec(`set role authenticated; set app.uid = '${SUPERVISOR}';`);
    await expect(db.query("select apply_plan($1)", [applyPayload()])).rejects.toThrow(/permission denied/);
    await db.exec("reset role;");
  });
});

describe("normal workflow: set_visit_progress (PGlite)", () => {
  let db: PGlite;
  const sannaVisits = data.visits.filter((v) => v.cleanerId === "sanna" && v.date === data.demoDate).sort((a, b) => a.startMin - b.startMin);
  const progress = (visitId: string, cleanerId: string, action: string) =>
    db.query<{ status: string }>("select (set_visit_progress($1, $2, $3)).status", [visitId, cleanerId, action]);

  beforeEach(async () => {
    db = await freshDb();
    await db.query("select reset_demo($1, null)", [buildResetPayload(data, profiles)]);
  });

  it("moves a visit scheduled -> in_progress -> done and logs both steps", async () => {
    const id = sannaVisits[0].id;
    expect((await progress(id, "sanna", "start")).rows[0].status).toBe("in_progress");
    expect((await progress(id, "sanna", "complete")).rows[0].status).toBe("done");
    expect(await count(db, `from visits where id = '${id}' and started_at is not null and completed_at is not null`)).toBe(1);
    expect(await count(db, "from audit_log where action in ('visit_start', 'visit_complete')")).toBe(2);
  });

  it("allows only one visit in progress at a time", async () => {
    await progress(sannaVisits[0].id, "sanna", "start");
    await expect(progress(sannaVisits[1].id, "sanna", "start")).rejects.toThrow(/already_in_progress/);
  });

  it("refuses someone else's visit and invalid transitions", async () => {
    const id = sannaVisits[0].id;
    await expect(progress(id, "matti", "start")).rejects.toThrow(/invalid_transition/);
    await expect(progress(id, "sanna", "complete")).rejects.toThrow(/invalid_transition/); // not started
    await progress(id, "sanna", "start");
    await progress(id, "sanna", "complete");
    await expect(progress(id, "sanna", "complete")).rejects.toThrow(/invalid_transition/); // twice
  });

  it("a started visit of a cleaner who then falls ill is not reassigned", async () => {
    const liisaFirst = data.visits.filter((v) => v.cleanerId === "liisa" && v.date === data.demoDate).sort((a, b) => a.startMin - b.startMin)[0];
    await progress(liisaFirst.id, "liisa", "start");
    // The plan was computed before she started: accepting it must fail as stale
    await expect(db.query("select apply_plan($1)", [applyPayload()])).rejects.toThrow(/plan_stale/);
  });

  it("only the server can call it", async () => {
    await db.exec(`set role authenticated; set app.uid = '${SANNA}';`);
    await expect(progress(sannaVisits[0].id, "sanna", "start")).rejects.toThrow(/permission denied/);
    await db.exec("reset role;");
  });
});
