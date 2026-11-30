import { NextResponse } from "next/server";
import { handleError, parseId, requireCleaner } from "@/lib/api";
import { HttpError, setVisitProgress } from "@/lib/db/repo";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/visits/progress { visitId, action: "start" | "complete" } – the cleaner's normal workflow.
 * The cleaner id comes from the session, never from the request body.
 */
export async function POST(req: Request) {
  try {
    const session = await requireCleaner();
    const body = await req.json().catch(() => ({}));
    const visitId = parseId(body.visitId, "visitId");
    if (body.action !== "start" && body.action !== "complete") throw new HttpError(400, "action: start tai complete");
    await setVisitProgress(createAdminClient(), visitId, session.cleanerId, body.action);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
