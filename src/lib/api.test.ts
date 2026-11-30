import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSession: vi.fn() }));

const { parseDate } = await import("./api");

describe("parseDate", () => {
  it("accepts a real date and falls back when empty", () => {
    expect(parseDate("2026-12-03", "x")).toBe("2026-12-03");
    expect(parseDate("", "2026-12-01")).toBe("2026-12-01");
  });
  it("rejects impossible dates with 400 instead of crashing", () => {
    for (const bad of ["2026-13-45", "2026-02-30", "3.12.2026", 20261203]) {
      expect(() => parseDate(bad, "x")).toThrow(/YYYY-MM-DD/);
    }
  });
});
