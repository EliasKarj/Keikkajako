import { NextResponse } from "next/server";
import { handleError, requireSupervisor } from "@/lib/api";
import { resetDemo, todayInHelsinki } from "@/lib/db/repo";
import { createAdminClient } from "@/lib/supabase/admin";

/** POST /api/demo/reset – wipe and regenerate the demo data (supervisor only). */
export async function POST() {
  try {
    await requireSupervisor();
    return NextResponse.json(await resetDemo(createAdminClient(), todayInHelsinki()));
  } catch (e) {
    return handleError(e);
  }
}
