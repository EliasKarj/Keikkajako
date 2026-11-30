// End to end: the real repo functions against real SQL (PGlite), through a minimal client.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { generateDemoData } from "@/lib/demo/generate";
import { pgliteClient } from "./pglite-client";
import { applyPlan, buildResetPayload, respondToConsent, respondToCustomer } from "./repo";

const data = generateDemoData("2026-11-30");

async function setup() {
  const db = new PGlite();
  await db.exec(`create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create role anon; create role authenticated; create publication supabase_realtime;`);
  const dir = path.resolve(import.meta.dirname, "../../../supabase/migrations");
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(path.join(dir, f), "utf8"));
  await db.query("select reset_demo($1, null)", [buildResetPayload(data, [])]);
  return db;
}

const row = async (db: PGlite, id: string) =>
  (await db.query<Record<string, unknown>>("select cleaner_id, status, pending_consent, date::text as date, start_time::text as start_time, declined_by from visits where id = $1", [id])).rows[0];

describe("answers to proposals (repo + SQL)", () => {
  let db: PGlite;
  let sannaVisit: string;
  let rescheduled: string;

  beforeEach(async () => {
    db = await setup();
    const { plan } = await applyPlan(pgliteClient(db), "liisa", data.demoDate, "test", null);
    sannaVisit = plan.assignments.find((a) => a.chosen.needsCleanerConsent)!.visitId;
    rescheduled = plan.reschedules[0].visitId;
  });

  it("the plan leaves Sanna's visit waiting for her answer, and it cannot be started yet", async () => {
    expect((await row(db, sannaVisit)).pending_consent).toBe(true);
    await expect(db.query("select set_visit_progress($1, 'sanna', 'start')", [sannaVisit])).rejects.toThrow(/invalid_transition/);
  });

  it("Sanna says yes: visit confirmed and the customer is told now", async () => {
    const before = (await db.query<{ n: number }>("select count(*)::int as n from outbox where visit_id = $1 and channel <> 'internal'", [sannaVisit])).rows[0].n;
    await respondToConsent(pgliteClient(db), sannaVisit, true, "sanna", "sanna");
    expect((await row(db, sannaVisit)).pending_consent).toBe(false);
    const after = (await db.query<{ n: number }>("select count(*)::int as n from outbox where visit_id = $1 and channel <> 'internal'", [sannaVisit])).rows[0].n;
    expect(after).toBe(before + 1);
  });

  it("Sanna says no: she is never proposed again for it, and the visit gets a new plan", async () => {
    const r = await respondToConsent(pgliteClient(db), sannaVisit, false, "sanna", "sanna");
    const v = await row(db, sannaVisit);
    expect(v.cleaner_id).not.toBe("sanna");
    expect(v.declined_by).toContain("sanna");
    expect(["new_substitute", "rescheduled"]).toContain(r.result);
  });

  it("someone else cannot answer for Sanna", async () => {
    await expect(respondToConsent(pgliteClient(db), sannaVisit, true, "matti", "matti")).rejects.toThrow(/Ei oma keikka/);
  });

  it("the customer declines the proposed day: a later day is proposed", async () => {
    const first = await row(db, rescheduled);
    const r = await respondToCustomer(pgliteClient(db), rescheduled, false, "supervisor");
    const second = await row(db, rescheduled);
    expect(r.result).toBe("new_proposal");
    expect(second.status).toBe("needs_reschedule");
    expect(String(second.date) > String(first.date)).toBe(true);
  });

  it("the customer accepts: the visit is booked on the proposed day", async () => {
    const proposed = await row(db, rescheduled);
    await respondToCustomer(pgliteClient(db), rescheduled, true, "supervisor");
    const booked = await row(db, rescheduled);
    expect(booked.status).toBe("scheduled");
    expect(booked.date).toBe(proposed.date);
  });

  it("answering twice fails instead of writing twice", async () => {
    await respondToCustomer(pgliteClient(db), rescheduled, true, "supervisor");
    await expect(respondToCustomer(pgliteClient(db), rescheduled, true, "supervisor")).rejects.toThrow(/ei odota uutta aikaa/);
  });
});

describe("a visit with no free time is never stuck", () => {
  let db: PGlite;
  let rescheduled: string;
  beforeEach(async () => {
    db = await setup();
    const { plan } = await applyPlan(pgliteClient(db), "liisa", data.demoDate, "test", null);
    rescheduled = plan.reschedules[0].visitId;
    // Simulate "no slot found": the proposal was cleared
    await db.query("update visits set cleaner_id = null where id = $1", [rescheduled]);
  });

  it("accept/decline are refused with a clear message", async () => {
    await expect(respondToCustomer(pgliteClient(db), rescheduled, "accept", "supervisor")).rejects.toThrow(/Etsi aika uudelleen/);
  });

  it("'retry' searches again and finds a slot", async () => {
    const r = await respondToCustomer(pgliteClient(db), rescheduled, "retry", "supervisor");
    expect(r.result).toBe("new_proposal");
    expect((await row(db, rescheduled)).cleaner_id).not.toBeNull();
  });

  it("'cancel' cancels the visit and confirms it to the customer", async () => {
    await respondToCustomer(pgliteClient(db), rescheduled, "cancel", "supervisor");
    expect((await row(db, rescheduled)).status).toBe("unassigned");
    const msg = await db.query<{ body: string }>("select body from outbox where visit_id = $1 order by created_at desc limit 1", [rescheduled]);
    expect(msg.rows[0].body).toMatch(/on peruttu/);
  });
});
