import { NextResponse } from "next/server";
import { handleError, parseDate, parseId, requireSupervisor } from "@/lib/api";
import { HttpError } from "@/lib/db/repo";
import { StalePlanError, applyPlan, previewPlan, todayInHelsinki } from "@/lib/db/repo";
import { pickDemoDate } from "@/lib/demo/generate";
import { createAdminClient } from "@/lib/supabase/admin";

/** GET /api/plan?cleanerId=liisa&date=YYYY-MM-DD – preview without changing anything. */
export async function GET(req: Request) {
  try {
    await requireSupervisor();
    const params = new URL(req.url).searchParams;
    const cleanerId = parseId(params.get("cleanerId"), "cleanerId");
    const date = parseDate(params.get("date"), pickDemoDate(todayInHelsinki()));
    return NextResponse.json({ plan: await previewPlan(createAdminClient(), cleanerId, date) });
  } catch (e) {
    return handleError(e);
  }
}

/**
 * POST /api/plan { cleanerId, date, signature } – accept.
 * The plan is recomputed on the server. If it differs from the one the supervisor saw
 * (`signature`), nothing is written and the fresh plan is returned with 409.
 * Accepting also records the absence if it was not recorded yet (preview from the UI).
 */
export async function POST(req: Request) {
  try {
    const session = await requireSupervisor();
    const body = await req.json().catch(() => ({}));
    const cleanerId = parseId(body.cleanerId, "cleanerId");
    const date = parseDate(body.date, pickDemoDate(todayInHelsinki()));
    if (typeof body.signature !== "string") throw new HttpError(400, "Puuttuva signature");
    const result = await applyPlan(createAdminClient(), cleanerId, date, session.userId, body.signature);
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof StalePlanError) return NextResponse.json({ error: e.message, plan: e.plan }, { status: 409 });
    return handleError(e);
  }
}
