import { NextResponse } from "next/server";
import { handleError, parseId, requireCleaner } from "@/lib/api";
import { HttpError, respondToConsent, respondToCustomer } from "@/lib/db/repo";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSession } from "@/lib/supabase/server";

/**
 * POST /api/visits/respond { visitId, kind: "consent" | "customer", accept: boolean, as?: "cleaner" }
 *
 * - "consent": the substitute's answer. Given by the substitute on their phone (own visits only)
 *   or recorded by the supervisor (e.g. after a phone call).
 * - "customer": the customer's answer to a proposed new time, recorded by the supervisor.
 *   `action`: "accept" | "decline" | "retry" (search again when no slot was found) | "cancel".
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const visitId = parseId(body.visitId, "visitId");
    if (body.kind !== "consent" && body.kind !== "customer") throw new HttpError(400, "kind: consent tai customer");
    const actions = ["accept", "decline", "retry", "cancel"];
    // consent: accept true/false. customer: action, or accept true/false as a shorthand
    const action = body.kind === "customer" && actions.includes(body.action) ? body.action : null;
    if (action === null && typeof body.accept !== "boolean") throw new HttpError(400, "accept: true tai false");

    const db = createAdminClient();
    // The phone view says it answers as the cleaner. Without this, a browser that also has a
    // supervisor session (two tabs) would record Sanna's answer as the supervisor's.
    if (body.kind === "consent" && body.as === "cleaner") {
      const cleaner = await requireCleaner();
      return NextResponse.json(await respondToConsent(db, visitId, body.accept, cleaner.cleanerId, cleaner.cleanerId));
    }
    const supervisor = await getSession("supervisor");
    if (body.kind === "customer") {
      if (!supervisor) throw new HttpError(401, "Kirjaudu sisään työnjohtajana");
      return NextResponse.json(await respondToCustomer(db, visitId, action ?? body.accept, supervisor.userId));
    }
    if (supervisor) return NextResponse.json(await respondToConsent(db, visitId, body.accept, supervisor.userId));
    const cleaner = await getSession("cleaner");
    if (!cleaner?.cleanerId) throw new HttpError(401, "Kirjaudu sisään");
    return NextResponse.json(await respondToConsent(db, visitId, body.accept, cleaner.cleanerId, cleaner.cleanerId));
  } catch (e) {
    return handleError(e);
  }
}
