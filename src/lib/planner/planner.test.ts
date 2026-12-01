import { describe, expect, it } from "vitest";
import { allergyConflict, evaluateCandidate, planAbsence, replanVisit } from "./planner";
import { haversineKm } from "./geo";
import { DEFAULT_CONFIG, type Cleaner, type Customer, type Visit } from "./types";

// Thursday
const DATE = "2026-12-03";

// Fictional points in Helsinki
const KALLIO = { lat: 60.1841, lng: 24.9497 };
const TOOLO = { lat: 60.1786, lng: 24.9196 };
const LAUTTASAARI = { lat: 60.1590, lng: 24.8790 };
const VUOSAARI = { lat: 60.2093, lng: 25.1428 };

const cust = (id: string, at: { lat: number; lng: number }, extra: Partial<Customer> = {}): Customer => ({
  id,
  name: `Asiakas ${id}`,
  district: id,
  ...at,
  access: "key_office",
  hasPets: false,
  petAllergy: false,
  regularCleanerId: null,
  notifyPreference: "sms",
  ...extra,
});

const cleaner = (id: string, home: { lat: number; lng: number }, extra: Partial<Cleaner> = {}): Cleaner => ({
  id,
  name: `Siivooja ${id}`,
  home,
  workDays: [1, 2, 3, 4, 5],
  shiftStartMin: 8 * 60,
  shiftEndMin: 17 * 60,
  ...extra,
});

const visit = (id: string, customerId: string, cleanerId: string | null, startH: number, extra: Partial<Visit> = {}): Visit => ({
  id,
  customerId,
  cleanerId,
  date: DATE,
  startMin: startH * 60,
  durationMin: 180,
  price: 130,
  type: "regular",
  status: "scheduled",
  ...extra,
});

const ctxFor = (customers: Customer[], history = {}) => ({
  cfg: DEFAULT_CONFIG,
  customers: new Map(customers.map((c) => [c.id, c])),
  history,
});

describe("geo", () => {
  it("measures Kallio–Töölö at roughly 1.8 km straight line", () => {
    expect(haversineKm(KALLIO, TOOLO)).toBeGreaterThan(1.5);
    expect(haversineKm(KALLIO, TOOLO)).toBeLessThan(2.2);
  });
});

describe("evaluateCandidate", () => {
  it("rejects a cleaner who does not work that weekday", () => {
    const c = cust("A", KALLIO);
    const r = evaluateCandidate(visit("v", "A", null, 9), cleaner("x", TOOLO, { workDays: [1, 2] }), [], ctxFor([c]));
    expect(r).toEqual({ cleanerId: "x", reason: "Ei työvuorossa tänä päivänä" });
  });

  it("rejects when the visit would overlap the cleaner's next visit", () => {
    const a = cust("A", KALLIO);
    const b = cust("B", TOOLO);
    const existing = [visit("e", "B", "x", 11)]; // 11–14
    const r = evaluateCandidate(visit("v", "A", null, 9), cleaner("x", TOOLO), existing, ctxFor([a, b]));
    expect("reason" in r && r.reason).toMatch(/Ei ehtisi seuraavaan/);
  });

  it("delays the start when the cleaner comes from a previous visit, within limits", () => {
    const a = cust("A", KALLIO);
    const b = cust("B", TOOLO);
    const existing = [visit("e", "B", "x", 8)]; // ends 11.00
    const r = evaluateCandidate(visit("v", "A", null, 11), cleaner("x", TOOLO), existing, ctxFor([a, b]));
    expect("totalCost" in r).toBe(true);
    if ("totalCost" in r) {
      expect(r.delayMin).toBeGreaterThan(0);
      expect(r.delayMin).toBeLessThan(20);
    }
  });

  it("requires door confirmation when the customer opens the door and the delay exceeds 30 min", () => {
    const a = cust("A", VUOSAARI, { access: "customer_opens" });
    const b = cust("B", LAUTTASAARI);
    // Previous visit in Lauttasaari ends exactly at 11.00, Vuosaari is ~15 km away
    const existing = [visit("e", "B", "x", 8)];
    const r = evaluateCandidate(visit("v", "A", null, 11, { durationMin: 120 }), cleaner("x", LAUTTASAARI), existing, ctxFor([a, b]));
    expect("totalCost" in r).toBe(true);
    if ("totalCost" in r) {
      expect(r.delayMin).toBeGreaterThan(30);
      expect(r.needsDoorConfirmation).toBe(true);
      expect(r.lines.some((l) => l.label.includes("oven avaus"))).toBe(true);
    }
  });

  it("does not require door confirmation when the office holds the key", () => {
    const a = cust("A", VUOSAARI, { access: "key_office" });
    const b = cust("B", LAUTTASAARI);
    const existing = [visit("e", "B", "x", 8)];
    const r = evaluateCandidate(visit("v", "A", null, 11, { durationMin: 120 }), cleaner("x", LAUTTASAARI), existing, ctxFor([a, b]));
    expect("totalCost" in r && r.needsDoorConfirmation).toBe(false);
  });

  it("never sends a cleaner straight from a pet home to an allergic household", () => {
    const allergic = cust("A", KALLIO, { petAllergy: true });
    const dogHome = cust("B", TOOLO, { hasPets: true });
    const existing = [visit("e", "B", "x", 8)];
    const r = evaluateCandidate(visit("v", "A", null, 12), cleaner("x", TOOLO), existing, ctxFor([allergic, dogHome]));
    expect("reason" in r && r.reason).toMatch(/allergikon/);
  });

  it("gives a bonus to a cleaner who already knows the customer", () => {
    const a = cust("A", KALLIO);
    const ctx = ctxFor([a], { "x:A": 4 });
    const known = evaluateCandidate(visit("v", "A", null, 9), cleaner("x", TOOLO), [], ctx);
    const stranger = evaluateCandidate(visit("v", "A", null, 9), cleaner("y", TOOLO), [], ctx);
    if (!("totalCost" in known) || !("totalCost" in stranger)) throw new Error("expected candidates");
    expect(known.totalCost).toBeLessThan(stranger.totalCost);
    expect(known.lines.some((l) => l.label.includes("4 aiempaa"))).toBe(true);
  });

  it("keeps real costs apart from weights: only mileage and travel time count as extra cost", () => {
    const a = cust("A", VUOSAARI, { access: "customer_opens" });
    const b = cust("B", LAUTTASAARI);
    const existing = [visit("e", "B", "x", 8)];
    const r = evaluateCandidate(visit("v", "A", null, 11, { durationMin: 120 }), cleaner("x", LAUTTASAARI), existing, ctxFor([a, b]));
    if (!("totalCost" in r)) throw new Error("expected a candidate");
    const costs = r.lines.filter((l) => l.kind === "cost");
    expect(costs.map((l) => l.label)).toEqual([expect.stringContaining("km-korvaus"), expect.stringContaining("työaikakustannus")]);
    // The delay is a weight: it changes the choice but is not money the company pays
    expect(r.lines.find((l) => l.label.startsWith("Myöhästyy"))?.kind).toBe("weight");
    expect(r.extraCostEur).toBeCloseTo(costs.reduce((s, l) => s + l.eur, 0), 2);
    expect(r.extraCostEur).toBeLessThan(r.totalCost);
  });
});

describe("planAbsence", () => {
  const customers = [
    cust("A", KALLIO),
    cust("B", TOOLO),
    cust("C", LAUTTASAARI),
    cust("D", VUOSAARI),
  ];
  const cleaners = [
    cleaner("sick", KALLIO),
    cleaner("near", KALLIO),
    cleaner("far", VUOSAARI),
  ];

  it("reassigns every affected visit without double-booking anyone", () => {
    const visits = [
      visit("v1", "A", "sick", 8, { durationMin: 120 }), // 8–10
      visit("v2", "B", "sick", 11, { durationMin: 120 }), // 11–13
    ];
    const plan = planAbsence({ date: DATE, absentCleanerId: "sick", cleaners, customers, visits, history: {} });

    expect(plan.assignments).toHaveLength(2);
    expect(plan.reschedules).toHaveLength(0);
    expect(plan.assignments.every((a) => a.chosen.cleanerId !== "sick")).toBe(true);
    // "near" can do both back to back; must not overlap
    const nearSlots = plan.assignments
      .filter((a) => a.chosen.cleanerId === "near")
      .map((a) => a.chosen.newStartMin)
      .sort((x, y) => x - y);
    for (let i = 1; i < nearSlots.length; i++) {
      expect(nearSlots[i] - nearSlots[i - 1]).toBeGreaterThanOrEqual(120);
    }
    expect(plan.summary.revenueKept).toBe(plan.summary.revenueAtRisk);
  });

  it("assigns the most constrained visit first so it is not starved", () => {
    // "far" has a visit in Kallio at 10.00, so it can only take Y (Kallio), not X (Vuosaari).
    // "near" could take either. Taking Y first (cheapest for near) would leave X with nobody;
    // hardest-first gives X to near and Y to far.
    const withE = [...customers, cust("E", KALLIO)];
    const visits = [
      visit("y", "A", "sick", 8, { durationMin: 90 }), // Kallio 8.00–9.30
      visit("x", "D", "sick", 8, { durationMin: 90 }), // Vuosaari 8.00–9.30
      visit("farBusy", "E", "far", 10, { durationMin: 300 }),
    ];
    const tight = [cleaner("sick", KALLIO), cleaner("near", KALLIO), cleaner("far", KALLIO)];
    const plan = planAbsence({ date: DATE, absentCleanerId: "sick", cleaners: tight, customers: withE, visits, history: {} });
    expect(plan.reschedules).toHaveLength(0);
    const who = Object.fromEntries(plan.assignments.map((a) => [a.visitId, a.chosen.cleanerId]));
    expect(who).toEqual({ x: "near", y: "far" });
  });

  it("proposes a later day when nobody can take the visit today", () => {
    const visits = [
      visit("v1", "A", "sick", 9),
      visit("busy1", "B", "near", 8, { durationMin: 540 }),
      visit("busy2", "D", "far", 8, { durationMin: 540 }),
    ];
    const plan = planAbsence({ date: DATE, absentCleanerId: "sick", cleaners, customers, visits, history: {} });
    expect(plan.assignments).toHaveLength(0);
    expect(plan.reschedules).toHaveLength(1);
    expect(plan.reschedules[0].reasons.length).toBe(2);
    // Friday 4.12. is free for everyone
    expect(plan.reschedules[0].proposal?.date).toBe("2026-12-04");
    expect(plan.summary.revenueKept).toBe(0);
  });

  it("prefers the regular cleaner when rescheduling to a later day", () => {
    const regularCustomers = customers.map((c) => (c.id === "A" ? { ...c, regularCleanerId: "sick" } : c));
    const visits = [
      visit("v1", "A", "sick", 9),
      visit("busy1", "B", "near", 8, { durationMin: 540 }),
      visit("busy2", "D", "far", 8, { durationMin: 540 }),
    ];
    const plan = planAbsence({ date: DATE, absentCleanerId: "sick", cleaners, customers: regularCustomers, visits, history: {} });
    expect(plan.reschedules[0].proposal?.cleanerId).toBe("sick");
  });

  it("ignores visits of other cleaners and other days", () => {
    const visits = [visit("other", "A", "near", 9), visit("tomorrow", "B", "sick", 9, { date: "2026-12-04" })];
    const plan = planAbsence({ date: DATE, absentCleanerId: "sick", cleaners, customers, visits, history: {} });
    expect(plan.summary.affectedVisits).toBe(0);
  });
});

describe("planAbsence: several absences (code review findings)", () => {
  const customers = [cust("A", KALLIO), cust("B", TOOLO), cust("C", LAUTTASAARI), cust("D", VUOSAARI)];

  it("never proposes a cleaner who is also absent that day", () => {
    // "liisa" is already sick and her day is empty, so she would be the cheapest substitute
    const cleaners = [cleaner("liisa", KALLIO), cleaner("sanna", KALLIO), cleaner("matti", TOOLO)];
    const visits = [visit("v1", "A", "sanna", 9)];
    const plan = planAbsence({
      date: DATE,
      absentCleanerId: "sanna",
      cleaners,
      customers,
      visits,
      history: {},
      absences: [{ cleanerId: "liisa", date: DATE }],
    });
    expect(plan.assignments).toHaveLength(1);
    expect(plan.assignments[0].chosen.cleanerId).toBe("matti");
  });

  it("does not propose an absent cleaner for a reschedule on the day they are absent", () => {
    const cleaners = [cleaner("sick", KALLIO), cleaner("near", KALLIO)];
    const visits = [visit("v1", "A", "sick", 9), visit("busy", "B", "near", 8, { durationMin: 540 })];
    const plan = planAbsence({
      date: DATE,
      absentCleanerId: "sick",
      cleaners,
      customers: customers.map((c) => (c.id === "A" ? { ...c, regularCleanerId: "sick" } : c)),
      visits,
      history: {},
      absences: [{ cleanerId: "sick", date: "2026-12-04" }], // sick again on Friday
    });
    expect(plan.reschedules[0].proposal?.date).toBe("2026-12-04");
    expect(plan.reschedules[0].proposal?.cleanerId).toBe("near");
  });

  it("does not double-book reschedule proposals made in the same plan", () => {
    // Nobody can take either visit today; tomorrow only "near" works, so both proposals
    // must not overlap or ignore travel between them.
    const cleaners = [cleaner("sick", KALLIO), cleaner("near", KALLIO, { workDays: [4, 5] })];
    const visits = [
      visit("v1", "A", "sick", 9, { durationMin: 120 }), // Kallio 9–11
      visit("v2", "D", "sick", 11, { durationMin: 120 }), // Vuosaari 11–13
      visit("busy", "B", "near", 8, { durationMin: 540 }),
    ];
    const plan = planAbsence({ date: DATE, absentCleanerId: "sick", cleaners, customers, visits, history: {}, absences: [] });
    const props = plan.reschedules.map((r) => r.proposal).filter((p) => p !== null);
    const sameSlot = props.filter((p) => p!.date === props[0]!.date && p!.cleanerId === props[0]!.cleanerId);
    // If both landed on the same cleaner and day, the second one must leave room for travel
    if (sameSlot.length === 2) {
      const [a, b] = [...sameSlot].sort((x, y) => x!.startMin - y!.startMin);
      expect(b!.startMin).toBeGreaterThanOrEqual(a!.startMin + 120 + 20);
    }
    expect(props).toHaveLength(2);
  });

  it("treats an earlier reschedule proposal as booked", () => {
    const cleaners = [cleaner("sick", KALLIO), cleaner("near", KALLIO, { workDays: [4, 5] })];
    const visits = [
      visit("v1", "A", "sick", 9, { durationMin: 120 }),
      visit("busy", "B", "near", 8, { durationMin: 540 }),
      // An earlier plan already offered "near" Friday 9–11 to another customer
      visit("offered", "C", "near", 9, { durationMin: 120, date: "2026-12-04", status: "needs_reschedule" }),
    ];
    // "sick" is off on Friday too, so only "near" could take Friday – but that slot is already offered
    const plan = planAbsence({
      date: DATE,
      absentCleanerId: "sick",
      cleaners,
      customers,
      visits,
      history: {},
      absences: [{ cleanerId: "sick", date: "2026-12-04" }],
    });
    const p = plan.reschedules[0].proposal;
    expect(!(p?.date === "2026-12-04" && p?.cleanerId === "near")).toBe(true);
  });
});

describe("clock and cleaner consent", () => {
  const customers = [cust("A", KALLIO), cust("B", TOOLO), cust("D", VUOSAARI)];

  it("nobody can leave before the current time", () => {
    const c = cleaner("x", KALLIO);
    const ctx = ctxFor(customers);
    const at9 = evaluateCandidate(visit("v", "A", null, 8, { durationMin: 120 }), c, [], ctx, { allowDelay: true, nowMin: 9 * 60 });
    expect("totalCost" in at9 && at9.newStartMin).toBeGreaterThanOrEqual(9 * 60);
  });

  it("a visit that can no longer be reached in time is proposed for another day", () => {
    const cleaners = [cleaner("sick", KALLIO), cleaner("x", KALLIO)];
    const visits = [visit("v1", "A", "sick", 8, { durationMin: 120 })];
    const plan = planAbsence({ date: DATE, absentCleanerId: "sick", cleaners, customers, visits, history: {}, nowMin: 11 * 60 });
    expect(plan.assignments).toHaveLength(0);
    expect(plan.reschedules).toHaveLength(1);
  });

  it("asks the cleaner when the visit would extend their planned day", () => {
    const ctx = ctxFor(customers);
    const later = [visit("own", "B", "x", 12.5, { durationMin: 120 })]; // day 12.30–14.30
    const r = evaluateCandidate(visit("v", "A", null, 8, { durationMin: 150 }), cleaner("x", KALLIO), later, ctx);
    if (!("totalCost" in r)) throw new Error("expected a candidate");
    expect(r.needsCleanerConsent).toBe(true);
    expect(r.dayExtensionMin).toBeGreaterThan(4 * 60);
    expect(r.lines.some((l) => l.label.includes("kysy siivoojalta"))).toBe(true);
  });

  it("no consent needed when the visit fits inside the planned day", () => {
    const ctx = ctxFor(customers);
    const day = [visit("m", "B", "x", 8, { durationMin: 120 }), visit("e", "B", "x", 14, { durationMin: 120 })];
    const r = evaluateCandidate(visit("v", "A", null, 11, { durationMin: 120 }), cleaner("x", KALLIO), day, ctx);
    if (!("totalCost" in r)) throw new Error("expected a candidate");
    expect(r.needsCleanerConsent).toBe(false);
  });

  it("prefers a cleaner who is already working at that time", () => {
    // Both live in Kallio; "busy" works 8–10 and 14–16 nearby, "free" has nothing booked today
    const cleaners = [cleaner("sick", KALLIO), cleaner("free", KALLIO), cleaner("busy", KALLIO)];
    const visits = [
      visit("v1", "A", "sick", 11, { durationMin: 120 }),
      visit("b1", "B", "busy", 8, { durationMin: 120 }),
      visit("b2", "B", "busy", 14, { durationMin: 120 }),
    ];
    const plan = planAbsence({ date: DATE, absentCleanerId: "sick", cleaners, customers, visits, history: {} });
    expect(plan.assignments[0].chosen.cleanerId).toBe("busy");
    expect(plan.summary.cleanerConsents).toBe(0);
  });
});

describe("replanVisit: answers to proposals", () => {
  const customers = [cust("A", KALLIO), cust("B", TOOLO)];
  const cleaners = [cleaner("sick", KALLIO), cleaner("sanna", KALLIO), cleaner("matti", TOOLO)];
  const original = visit("v1", "A", "sick", 9);

  it("finds another substitute when the first one declines", () => {
    const r = replanVisit({
      date: DATE,
      absentCleanerId: "sick",
      cleaners,
      customers,
      visits: [],
      history: {},
      visit: original,
      excludeCleanerIds: ["sanna"],
    });
    expect(r.assignment?.cleanerId).toBe("matti");
  });

  it("proposes a later day when nobody else can take it", () => {
    const r = replanVisit({
      date: DATE,
      absentCleanerId: "sick",
      cleaners,
      customers,
      visits: [],
      history: {},
      visit: original,
      excludeCleanerIds: ["sanna", "matti"],
    });
    expect(r.assignment).toBeNull();
    expect(r.proposal?.date).toBe("2026-12-04");
  });

  it("after the customer declines a day, proposes a slot after that day", () => {
    const r = replanVisit({
      date: DATE,
      absentCleanerId: "sick",
      cleaners,
      customers,
      visits: [],
      history: {},
      visit: original,
      rescheduleAfter: "2026-12-04",
    });
    expect(r.assignment).toBeNull();
    // Friday was declined, the weekend is skipped
    expect(r.proposal?.date).toBe("2026-12-07");
    expect(r.proposal?.startMin).toBe(9 * 60);
  });
});

describe("waiting times and early visits (feedback)", () => {
  const customers = [cust("A", KALLIO), cust("B", TOOLO), cust("D", VUOSAARI)];

  it("the commute to the first visit happens before the shift, so an 8.00 visit can start at 8.00", () => {
    const r = evaluateCandidate(visit("v", "B", null, 8), cleaner("x", KALLIO), [], ctxFor(customers), { allowDelay: false });
    expect("totalCost" in r && r.newStartMin).toBe(8 * 60);
  });

  it("an 8.00 visit can be rescheduled to another day at 8.00", () => {
    const cleaners = [cleaner("sick", KALLIO), cleaner("x", TOOLO)];
    const visits = [visit("v1", "A", "sick", 8), visit("busy", "B", "x", 8, { durationMin: 540 })];
    const plan = planAbsence({ date: DATE, absentCleanerId: "sick", cleaners, customers, visits, history: {}, absences: [{ cleanerId: "sick", date: "2026-12-04" }] });
    expect(plan.reschedules[0].proposal).toEqual({ date: "2026-12-04", startMin: 8 * 60, cleanerId: "x" });
  });

  it("penalises leaving a cleaner waiting, and prefers filling an existing gap", () => {
    // "gappy" has 8–10 and 14–16 in Töölö: an 11.00 visit in Töölö fills the gap.
    // "early" has 8–10 only: the same visit leaves an hour of waiting and extends nothing else.
    const ctx = ctxFor(customers);
    const gappy = [visit("g1", "B", "x", 8, { durationMin: 120 }), visit("g2", "B", "x", 14, { durationMin: 120 })];
    const lonely = [visit("l1", "B", "y", 8, { durationMin: 120 })];
    const fill = evaluateCandidate(visit("v", "B", null, 11, { durationMin: 120 }), cleaner("x", TOOLO), gappy, ctx);
    const waits = evaluateCandidate(visit("v", "B", null, 11, { durationMin: 120 }), cleaner("y", TOOLO), lonely, ctx);
    if (!("totalCost" in fill) || !("totalCost" in waits)) throw new Error("expected candidates");
    expect(fill.lines.some((l) => l.label.startsWith("Täyttää tyhjän välin"))).toBe(true);
    expect(waits.lines.some((l) => l.label.startsWith("Odotusta"))).toBe(true);
    expect(fill.totalCost).toBeLessThan(waits.totalCost);
  });
});

describe("allergyConflict: one rule shared by the planner and manual moves", () => {
  const c = (o: Partial<Customer>) => cust("X", KALLIO, o);
  it("refuses an allergic home straight after a pet home, and a pet home straight before one", () => {
    expect(allergyConflict(c({ petAllergy: true }), c({ hasPets: true }), null)).toMatch(/lemmikkitaloudesta/);
    expect(allergyConflict(c({ hasPets: true }), null, c({ petAllergy: true }))).toMatch(/allergikkokoti/);
  });
  it("allows everything else", () => {
    expect(allergyConflict(c({ petAllergy: true }), null, c({ hasPets: true }))).toBeNull();
    expect(allergyConflict(c({}), c({ hasPets: true }), c({ petAllergy: true }))).toBeNull();
  });
});
