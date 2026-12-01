// Manual moves end to end: the real repo function against real SQL (PGlite).
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { generateDemoData } from "@/lib/demo/generate";
import { pgliteClient } from "./pglite-client";
import { buildResetPayload, moveVisit } from "./repo";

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
  (await db.query<{ cleaner_id: string; start_time: string; status: string }>(
    "select cleaner_id, start_time::text as start_time, status from visits where id = $1",
    [id],
  )).rows[0];
const outboxFor = async (db: PGlite, id: string) =>
  (await db.query<{ recipient: string; channel: string }>("select recipient, channel from outbox where visit_id = $1", [id])).rows;

describe("moveVisit (repo + SQL)", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await setup();
  });

  it("moves the visit, stores the messages and logs who did it, in one go", async () => {
    const r = await moveVisit(pgliteClient(db), "v0002", { cleanerId: "jari", startMin: 705 }, { cleanerId: "liisa", startMin: 660 }, "boss", data.demoDate);
    expect(r.moved).toBe(true);
    expect(await row(db, "v0002")).toMatchObject({ cleaner_id: "jari", start_time: "11:45:00", status: "scheduled" });
    expect((await outboxFor(db, "v0002")).length).toBe(r.messages.length);
    const audit = (await db.query<{ actor: string }>("select actor from audit_log where action = 'visit_moved'")).rows;
    expect(audit).toEqual([{ actor: "boss" }]);
  });

  it("refuses a move the rules block, and writes nothing", async () => {
    await expect(
      moveVisit(pgliteClient(db), "v0001", { cleanerId: "matti", startMin: 540 }, { cleanerId: "liisa", startMin: 480 }, "boss", data.demoDate),
    ).rejects.toMatchObject({ status: 422 });
    expect((await row(db, "v0001")).cleaner_id).toBe("liisa");
    expect(await outboxFor(db, "v0001")).toEqual([]);
  });

  it("a move that lengthens the cleaner's day is saved only after the supervisor confirms the agreement", async () => {
    const move = (agreed: boolean) =>
      moveVisit(pgliteClient(db), "v0002", { cleanerId: "sanna", startMin: 600 }, { cleanerId: "liisa", startMin: 660 }, "boss", data.demoDate, agreed);
    await expect(move(false)).rejects.toMatchObject({ status: 422 });
    expect((await row(db, "v0002")).cleaner_id).toBe("liisa");
    expect(await outboxFor(db, "v0002")).toEqual([]);

    expect((await move(true)).moved).toBe(true);
    expect(await row(db, "v0002")).toMatchObject({ cleaner_id: "sanna", start_time: "10:00:00" });
  });

  it("refuses when the visit changed after the supervisor started dragging it", async () => {
    await db.query("update visits set start_time = '11:15' where id = 'v0002'");
    await expect(
      moveVisit(pgliteClient(db), "v0002", { cleanerId: "jari", startMin: 705 }, { cleanerId: "liisa", startMin: 660 }, "boss", data.demoDate),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("refuses a visit that is waiting for a substitute's answer", async () => {
    await db.query("update visits set pending_consent = true where id = 'v0002'");
    await expect(
      moveVisit(pgliteClient(db), "v0002", { cleanerId: "jari", startMin: 705 }, { cleanerId: "liisa", startMin: 660 }, "boss", data.demoDate),
    ).rejects.toMatchObject({ status: 422 });
  });
});
