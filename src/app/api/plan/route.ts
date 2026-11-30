import { NextResponse } from "next/server";
import { handleError, parseDate, parseId, requireSupervisor } from "@/lib/api";
import { applyPlan, previewPlan, todayInHelsinki } from "@/lib/db/repo";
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

/** POST /api/plan { cleanerId, date } – accept: recompute and write the plan. */
export async function POST(req: Request) {
  try {
    const session = await requireSupervisor();
    const body = await req.json().catch(() => ({}));
    const cleanerId = parseId(body.cleanerId, "cleanerId");
    const date = parseDate(body.date, pickDemoDate(todayInHelsinki()));
    const result = await applyPlan(createAdminClient(), cleanerId, date, session.userId);
    return NextResponse.json(result);
  } catch (e) {
    return handleError(e);
  }
}
