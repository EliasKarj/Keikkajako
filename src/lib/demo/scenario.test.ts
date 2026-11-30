import { describe, expect, it } from "vitest";
import { DEMO_CLOCK_MIN, generateDemoData, pickDemoDate } from "./generate";
import { planAbsence } from "@/lib/planner/planner";

// The guided demo must show the same story every time, whatever weekday it is opened on.
describe("demo scenario", () => {
  for (const today of ["2026-11-30", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]) {
    it(`shows assignment, door confirmation, cleaner consent, allergy rule and reschedule (${today})`, () => {
      const data = generateDemoData(today);
      const plan = planAbsence({
        date: data.demoDate,
        absentCleanerId: data.scenarioCleanerId,
        cleaners: data.cleaners,
        customers: data.customers,
        visits: data.visits,
        history: data.history,
        nowMin: DEMO_CLOCK_MIN,
      });
      expect(plan.summary.affectedVisits).toBe(3);
      // Sanna's day normally starts at 12.30, so taking the 8.00 visit needs her consent
      expect(plan.summary.cleanerConsents).toBe(1);
      expect(plan.assignments).toHaveLength(2);
      expect(plan.summary.doorConfirmations).toBe(1);
      expect(plan.reschedules).toHaveLength(1);
      expect(plan.reschedules[0].reasons.some((r) => r.reason.includes("allergikon"))).toBe(true);
      expect(plan.reschedules[0].proposal).not.toBeNull();
    });
  }

  it("uses the next Monday when opened on a weekend", () => {
    expect(pickDemoDate("2026-12-05")).toBe("2026-12-07");
    expect(pickDemoDate("2026-12-03")).toBe("2026-12-03");
  });

  it("contains no visit that overlaps another visit of the same cleaner", () => {
    const { visits } = generateDemoData("2026-12-03");
    const byDay = new Map<string, typeof visits>();
    for (const v of visits) {
      const k = `${v.cleanerId}:${v.date}`;
      byDay.set(k, [...(byDay.get(k) ?? []), v]);
    }
    for (const list of byDay.values()) {
      const s = [...list].sort((a, b) => a.startMin - b.startMin);
      for (let i = 1; i < s.length; i++) {
        expect(s[i].startMin).toBeGreaterThanOrEqual(s[i - 1].startMin + s[i - 1].durationMin);
      }
    }
  });
});
