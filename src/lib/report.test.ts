import { describe, expect, it } from "vitest";
import type { Plan } from "@/lib/planner/types";
import { costShare, helsinkiDate, reportCsv, substitutionReport, type AuditRow } from "./report";

const summary = (over: Partial<Plan["summary"]> = {}): Plan["summary"] => ({
  affectedVisits: 3,
  revenueAtRisk: 338,
  revenueKept: 234,
  extraKm: 13.9,
  extraTravelMin: 44,
  extraCostEur: 22.51,
  doorConfirmations: 1,
  cleanerConsents: 1,
  reschedules: 1,
  ...over,
});

const planRow = (date: string, cleanerId: string, s = summary(), createdAt = `${date}T05:00:00Z`): AuditRow => ({
  action: "plan_applied",
  payload: { cleanerId, date, summary: s },
  created_at: createdAt,
});

const event = (action: string, createdAt: string): AuditRow => ({ action, payload: {}, created_at: createdAt });

// Tuesday 1.12.2026 is in ISO week 49 (Mon 30.11. – Sun 6.12.)
const TUESDAY = "2026-12-01";

describe("substitutionReport", () => {
  it("adds up the accepted plans of the week", () => {
    const r = substitutionReport(
      [planRow("2026-11-30", "liisa"), planRow(TUESDAY, "jari", summary({ affectedVisits: 2, reschedules: 0, revenueKept: 180, revenueAtRisk: 180, extraCostEur: 10 }))],
      TUESDAY,
    );
    expect(r.week).toBe(49);
    expect([r.weekStart, r.weekEnd]).toEqual(["2026-11-30", "2026-12-04"]);
    expect(r.sickCalls).toBe(2);
    expect(r.affectedVisits).toBe(5);
    expect(r.coveredSameDay).toBe(4);
    expect(r.rescheduled).toBe(1);
    expect(r.revenueKept).toBe(414);
    expect(r.extraCostEur).toBe(32.51);
  });

  it("leaves out plans and events from other weeks", () => {
    const r = substitutionReport(
      [planRow("2026-11-27", "liisa"), planRow("2026-12-07", "jari"), event("consent_declined", "2026-11-29T10:00:00Z")],
      TUESDAY,
    );
    expect(r.sickCalls).toBe(0);
    expect(r.consentsDeclined).toBe(0);
  });

  it("places a plan by the day of the sick call, not by when it was accepted", () => {
    // Accepted on Monday of the next week for a Friday sick call: still this week's
    const r = substitutionReport([planRow("2026-12-04", "liisa", summary(), "2026-12-07T06:00:00Z")], TUESDAY);
    expect(r.sickCalls).toBe(1);
  });

  it("counts what happened after the plans were accepted", () => {
    const r = substitutionReport(
      [
        event("consent_declined", "2026-12-01T07:00:00Z"),
        event("reschedule_accepted", "2026-12-01T08:00:00Z"),
        event("visit_cancelled", "2026-12-02T08:00:00Z"),
        event("visit_moved", "2026-12-02T09:00:00Z"),
        event("visit_start", "2026-12-02T09:00:00Z"),
      ],
      TUESDAY,
    );
    expect([r.consentsDeclined, r.reschedulesAccepted, r.cancelled, r.manualMoves]).toEqual([1, 1, 1, 1]);
  });

  it("uses Finnish time for the day of an event", () => {
    // 22.30 UTC on Sunday is already Monday 0.30 in Helsinki
    expect(helsinkiDate("2026-11-29T22:30:00Z")).toBe("2026-11-30");
    expect(substitutionReport([event("visit_cancelled", "2026-11-29T22:30:00Z")], TUESDAY).cancelled).toBe(1);
  });

  it("has no cost share when no revenue was kept", () => {
    expect(costShare(substitutionReport([], TUESDAY))).toBeNull();
    const r = substitutionReport([planRow(TUESDAY, "liisa")], TUESDAY);
    expect(costShare(r)).toBeCloseTo(22.51 / 234, 5);
  });
});

describe("reportCsv", () => {
  it("writes one row per plan with Finnish decimal commas", () => {
    const csv = reportCsv(substitutionReport([planRow(TUESDAY, "liisa")], TUESDAY), () => "Liisa K.");
    const [header, row] = csv.split("\r\n");
    expect(header.split(";")[0]).toBe("Päivä");
    expect(row).toBe("2026-12-01;Liisa K.;3;2;1;234;338;22,51;13,9;44");
  });
});
