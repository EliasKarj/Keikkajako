import "server-only";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { HttpError } from "@/lib/db/repo";
import { getSession, type Session } from "@/lib/supabase/server";

export async function requireSupervisor(): Promise<Session> {
  const session = await getSession("supervisor");
  if (!session) throw new HttpError(401, "Kirjaudu sisään työnjohtajana");
  return session;
}

export async function requireCleaner(): Promise<Session & { cleanerId: string }> {
  const session = await getSession("cleaner");
  if (!session?.cleanerId) throw new HttpError(401, "Kirjaudu sisään siivoojana");
  return session as Session & { cleanerId: string };
}

/** Constant-time comparison so the secret cannot be guessed byte by byte from response times. */
export function hasValidWebhookSecret(req: Request): boolean {
  const expected = process.env.WEBHOOK_SECRET;
  const given = req.headers.get("x-webhook-secret");
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function handleError(e: unknown) {
  if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error(e);
  return NextResponse.json({ error: "Palvelinvirhe" }, { status: 500 });
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function parseDate(value: unknown, fallback: string): string {
  if (value === undefined || value === null || value === "") return fallback;
  // The regex alone would accept 2026-13-45; round-tripping through Date rejects impossible dates
  const ok =
    typeof value === "string" &&
    DATE_RE.test(value) &&
    (() => {
      const d = new Date(`${value}T12:00:00Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
    })();
  if (!ok) throw new HttpError(400, "Päivämäärä muodossa YYYY-MM-DD");
  return value as string;
}

export function parseId(value: unknown, name: string): string {
  if (typeof value !== "string" || !/^[a-z0-9_-]{1,40}$/i.test(value)) throw new HttpError(400, `Virheellinen ${name}`);
  return value;
}
