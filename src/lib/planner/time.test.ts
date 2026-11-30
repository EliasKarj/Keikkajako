import { describe, expect, it } from "vitest";
import { addDays, isoWeek } from "./time";

describe("isoWeek", () => {
  it("numbers weeks the ISO way, across the turn of the year", () => {
    expect(isoWeek("2026-11-30")).toBe(49);
    expect(isoWeek("2027-01-11")).toBe(2);
    expect(isoWeek("2027-01-01")).toBe(53); // Friday: still the last week of 2026
    expect(isoWeek("2025-12-29")).toBe(1); // Monday: already week 1 of 2026
  });

  it("weeks counted back from early January stay positive (sick-call chart labels)", () => {
    const labels = [7, 6, 5, 4, 3, 2, 1].map((k) =>
      isoWeek(addDays("2027-01-11", -7 * k)),
    );
    expect(labels).toEqual([48, 49, 50, 51, 52, 53, 1]);
  });
});
