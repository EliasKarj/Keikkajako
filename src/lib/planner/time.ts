/** 570 -> "9.30" (Finnish clock notation) */
export function fmtTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return `${h}.${m.toString().padStart(2, "0")}`;
}

/** "09:30" or "9.30" -> 570 */
export function parseTime(s: string): number {
  const [h, m] = s.split(/[:.]/).map(Number);
  return h * 60 + (m || 0);
}

/** ISO weekday 1 = Monday ... 7 = Sunday, for a YYYY-MM-DD date. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "2026-12-03" -> "to 3.12." */
export function fmtDate(date: string): string {
  const names = ["", "ma", "ti", "ke", "to", "pe", "la", "su"];
  const [, m, d] = date.split("-").map(Number);
  return `${names[isoWeekday(date)]} ${d}.${m}.`;
}
