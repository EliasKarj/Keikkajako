import { describe, expect, it } from "vitest";
import { buildMessages } from "./messages";
import { planAbsence } from "./planner";
import { generateDemoData } from "@/lib/demo/generate";

describe("buildMessages (demo scenario)", () => {
  const data = generateDemoData("2026-12-03");
  const plan = planAbsence({
    date: data.demoDate,
    absentCleanerId: data.scenarioCleanerId,
    cleaners: data.cleaners,
    customers: data.customers,
    visits: data.visits,
    history: data.history,
  });
  const messages = buildMessages(plan, data.visits, data.customers, data.cleaners);

  it("tells every substitute about their new visit", () => {
    expect(messages.filter((m) => m.channel === "internal")).toHaveLength(plan.assignments.length);
  });

  it("asks the customer to confirm the door by SMS when the substitute is late", () => {
    const door = plan.assignments.find((a) => a.chosen.needsDoorConfirmation)!;
    const msg = messages.find((m) => m.visitId === door.visitId && m.channel === "sms");
    expect(msg?.body).toMatch(/Pääsetkö avaamaan oven/);
  });

  it("proposes the new time to a rescheduled customer", () => {
    const r = plan.reschedules[0];
    const msg = messages.find((m) => m.visitId === r.visitId);
    expect(msg?.body).toMatch(/Ehdotamme uudeksi ajaksi/);
  });

  it("warns the substitute about an allergic household", () => {
    // allergic household is rescheduled in the demo, so check the rule on a synthetic plan
    const allergic = data.customers.find((c) => c.petAllergy)!;
    const visit = data.visits.find((v) => v.customerId === allergic.id)!;
    const fake = {
      ...plan,
      reschedules: [],
      assignments: [{ visitId: visit.id, alternatives: [], chosen: { ...plan.assignments[0].chosen, needsDoorConfirmation: false } }],
    };
    const internal = buildMessages(fake, data.visits, data.customers, data.cleaners).find((m) => m.channel === "internal")!;
    expect(internal.body).toMatch(/allergikkokoti/);
  });

  it("asks the substitute first when the visit extends their day, and holds the customer message", () => {
    const consent = plan.assignments.find((a) => a.chosen.needsCleanerConsent)!;
    const forVisit = messages.filter((m) => m.visitId === consent.visitId);
    expect(forVisit).toHaveLength(1);
    expect(forVisit[0].channel).toBe("internal");
    expect(forVisit[0].body).toMatch(/^Pystytkö ottamaan sijaiskeikan .* Vastaa K tai E\.$/);
  });

  it("only says 'regular cleaner' when the absent cleaner really is the customer's regular one", () => {
    const sanna = plan.assignments.find((a) => !a.chosen.needsCleanerConsent)!;
    const customer = data.customers.find((c) => c.id === data.visits.find((v) => v.id === sanna.visitId)!.customerId)!;
    const asRegular = buildMessages(plan, data.visits, data.customers, data.cleaners).find((m) => m.visitId === sanna.visitId && m.channel !== "internal");
    const notRegular = buildMessages(plan, data.visits, data.customers.map((c) => (c.id === customer.id ? { ...c, regularCleanerId: "matti" } : c)), data.cleaners).find(
      (m) => m.visitId === sanna.visitId && m.channel !== "internal",
    );
    expect(asRegular?.body).toMatch(/^Hei! Vakiosiivoojasi/);
    expect(notRegular?.body).toMatch(/^Hei! Siivoojasi/);
    expect(notRegular?.body).not.toMatch(/palaa seuraavalla kerralla/);
  });

  it("does not impersonate the company in customer messages", () => {
    for (const m of messages) expect(m.body).not.toMatch(/Kotova/);
  });
});
