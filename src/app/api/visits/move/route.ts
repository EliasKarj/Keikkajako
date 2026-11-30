import { NextResponse } from "next/server";
import { handleError, parseId, requireSupervisor } from "@/lib/api";
import { HttpError, moveVisit, todayInHelsinki } from "@/lib/db/repo";
import { createAdminClient } from "@/lib/supabase/admin";

const parseMin = (v: unknown, name: string) => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v >= 24 * 60) throw new HttpError(400, `Virheellinen ${name}`);
  return v;
};

/**
 * POST /api/visits/move { visitId, toCleanerId, toStartMin, fromCleanerId, fromStartMin }
 * Supervisor only. `from*` is where the visit was on the supervisor's screen (stale check).
 */
export async function POST(req: Request) {
  try {
    const session = await requireSupervisor();
    const body = await req.json().catch(() => ({}));
    const result = await moveVisit(
      createAdminClient(),
      parseId(body.visitId, "visitId"),
      { cleanerId: parseId(body.toCleanerId, "toCleanerId"), startMin: parseMin(body.toStartMin, "toStartMin") },
      {
        cleanerId: body.fromCleanerId === null ? null : parseId(body.fromCleanerId, "fromCleanerId"),
        startMin: parseMin(body.fromStartMin, "fromStartMin"),
      },
      session.userId,
      todayInHelsinki(),
    );
    return NextResponse.json(result);
  } catch (e) {
    return handleError(e);
  }
}
