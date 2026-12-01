import { describe, expect, it } from "vitest";
import { generateDemoData } from "@/lib/demo/generate";
import { checkMove, type MoveInput } from "./move";

const data = generateDemoData("2026-11-30"); // Monday
const visit = (id: string) => data.visits.find((v) => v.id === id)!;

const input = (id: string, toCleanerId: string, toStartMin: number, extra: Partial<MoveInput> = {}): MoveInput => ({
  visit: visit(id),
  toCleanerId,
  toStartMin,
  cleaners: data.cleaners,
  customers: data.customers,
  visits: data.visits,
  absences: [],
  ...extra,
});

describe("checkMove: what the supervisor is warned about before a manual move", () => {
  it("a move to a free slot of a working cleaner has no blockers", () => {
    // Jari: 8.00–11.15 and 14.00–16.30. Liisa's 11.00 visit (120 min) fits at 11.45.
    const r = checkMove(input("v0002", "jari", 11 * 60 + 45));
    expect(r.blockers).toEqual([]);
    expect(r.changed).toBe(true);
  });

  it("blocks a move that overlaps another visit", () => {
    const r = checkMove(input("v0001", "matti", 9 * 60));
    expect(r.blockers.join(" ")).toMatch(/päällekkäin/);
  });

  it("blocks a cleaner who is off sick that day", () => {
    const r = checkMove(input("v0004", "liisa", 11 * 60 + 30, { absences: [{ cleanerId: "liisa", date: data.demoDate }] }));
    expect(r.blockers.join(" ")).toMatch(/sairaana/);
  });

  it("blocks a cleaner who does not work that weekday", () => {
    const r = checkMove(input("v0001", "aino", 8 * 60)); // Aino works Tue–Fri
    expect(r.blockers.join(" ")).toMatch(/työvuorossa/);
  });

  it("blocks a visit that is already done or in progress", () => {
    const done = { ...visit("v0004"), status: "done" as const };
    expect(checkMove({ ...input("v0004", "jari", 11 * 60 + 30), visit: done }).blockers.join(" ")).toMatch(/Valmista/);
  });

  it("blocks a time that has already passed today", () => {
    const r = checkMove(input("v0004", "matti", 6 * 60, { nowMin: 6 * 60 + 45 }));
    expect(r.blockers.join(" ")).toMatch(/mennyt/);
  });

  it("blocks arriving at an allergic home straight from a pet home", () => {
    // Make Jari's morning customer a pet home, then put Liisa's allergic customer right after it
    const customers = data.customers.map((c) => (c.id === "c008" ? { ...c, hasPets: true } : c));
    const r = checkMove(input("v0003", "jari", 11 * 60 + 30, { customers }));
    expect(r.blockers.join(" ")).toMatch(/allergi/i);
  });

  it("warns, but does not block, when the cleaner would not make it to the next visit in time", () => {
    // 11.30 + 150 min = 14.00, exactly when Jari's next visit starts: no time to drive
    const r = checkMove(input("v0001", "jari", 11 * 60 + 30));
    expect(r.blockers).toEqual([]);
    expect(r.warnings.join(" ")).toMatch(/seuraava/i);
  });

  it("warns when the visit runs past the end of the shift", () => {
    const r = checkMove(input("v0018", "elina", 15 * 60 + 30)); // 120 min -> 17.30
    expect(r.warnings.join(" ")).toMatch(/vuoro/i);
  });

  it("dropping a visit where it already is changes nothing", () => {
    const r = checkMove(input("v0004", "matti", 8 * 60));
    expect(r.changed).toBe(false);
    expect(r.messages).toEqual([]);
  });
});

describe("checkMove: when the cleaner must agree first", () => {
  it("a move inside the cleaner's agreed day needs no agreement", () => {
    // Jari's day is 8.00–16.30; the gap at 11.45 is inside it
    expect(checkMove(input("v0002", "jari", 11 * 60 + 45)).agreementNeeded).toBeNull();
  });

  it("moving a visit later within the cleaner's own day needs no agreement", () => {
    // Liisa's own visit, 8.00 -> 8.30: still between her first and last visit
    expect(checkMove(input("v0001", "liisa", 8 * 60 + 30)).agreementNeeded).toBeNull();
  });

  it("a move that starts the cleaner's day earlier needs agreement, with the extra hours", () => {
    // Sanna's day starts at 12.30; 10.00–12.00 adds 2.5 h
    const r = checkMove(input("v0002", "sanna", 10 * 60));
    expect(r.blockers).toEqual([]);
    expect(r.agreementNeeded).toMatch(/pitenee 2,5 h/);
  });

  it("a move past the end of the shift needs agreement", () => {
    expect(checkMove(input("v0018", "elina", 15 * 60 + 30)).agreementNeeded).toMatch(/työvuoron/);
  });
});

describe("checkMove: messages", () => {
  it("new cleaner: tells the new and the old cleaner, and the customer in their channel", () => {
    const r = checkMove(input("v0002", "jari", 11 * 60 + 45));
    const to = (name: string) => r.messages.filter((m) => m.recipient.startsWith(name));
    expect(to("Jari")[0].channel).toBe("internal");
    expect(to("Liisa")[0].channel).toBe("internal");
    const customer = r.messages.find((m) => m.channel !== "internal")!;
    expect(customer.channel).toBe("sms"); // c002 prefers SMS
    expect(customer.body).toMatch(/Jari/);
    expect(customer.body).toMatch(/11\.45/);
  });

  it("does not message a cleaner who is off sick", () => {
    const r = checkMove(input("v0002", "jari", 11 * 60 + 45, { absences: [{ cleanerId: "liisa", date: data.demoDate }] }));
    expect(r.messages.some((m) => m.recipient.startsWith("Liisa"))).toBe(false);
  });

  it("a new time is always told to the customer, even one who does not want routine messages", () => {
    const r = checkMove(input("v0004", "matti", 8 * 60 + 15)); // c004: notifyPreference none
    const customer = r.messages.find((m) => m.channel !== "internal")!;
    expect(customer.channel).toBe("sms");
    expect(customer.body).toMatch(/8\.00.*8\.15/);
    expect(r.messages.filter((m) => m.channel === "internal")).toHaveLength(1);
  });

  it("only a new cleaner, same time, customer who wants no messages: customer is not messaged", () => {
    const r = checkMove(input("v0004", "sanna", 8 * 60)); // Sanna's day starts at 12.30
    expect(r.messages.some((m) => m.channel !== "internal")).toBe(false);
  });
});
