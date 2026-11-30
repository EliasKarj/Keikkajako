import { NextResponse } from "next/server";
import { handleError, parseId } from "@/lib/api";
import { HttpError, respondToConsent, respondToCustomer } from "@/lib/db/repo";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSession } from "@/lib/supabase/server";

/**
 * POST /api/visits/respond { visitId, kind: "consent" | "customer", accept: boolean }
 *
 * - "consent": the substitute's answer. Given by the substitute on their phone (own visits only)
 *   or recorded by the supervisor (e.g. after a phone call).
 * - "customer": the customer's answer to a proposed new time, recorded by the supervisor.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const visitId = parseId(body.visitId, "visitId");
    if (body.kind !== "consent" && body.kind !== "customer") throw new HttpError(400, "kind: consent tai customer");
    if (typeof body.accept !== "boolean") throw new HttpError(400, "accept: true tai false");

    const supervisor = await getSession("supervisor");
    const db = createAdminClient();
    if (body.kind === "customer") {
      if (!supervisor) throw new HttpError(401, "Kirjaudu sisään työnjohtajana");
      return NextResponse.json(await respondToCustomer(db, visitId, body.accept, supervisor.userId));
    }
    if (supervisor) return NextResponse.json(await respondToConsent(db, visitId, body.accept, supervisor.userId));
    const cleaner = await getSession("cleaner");
    if (!cleaner?.cleanerId) throw new HttpError(401, "Kirjaudu sisään");
    return NextResponse.json(await respondToConsent(db, visitId, body.accept, cleaner.cleanerId, cleaner.cleanerId));
  } catch (e) {
    return handleError(e);
  }
}
