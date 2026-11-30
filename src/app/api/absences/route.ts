import { NextResponse } from "next/server";
import { handleError, hasValidWebhookSecret, parseDate, parseId, requireSupervisor } from "@/lib/api";
import { HttpError, previewPlan, recordAbsence, todayInHelsinki } from "@/lib/db/repo";
import { pickDemoDate } from "@/lib/demo/generate";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/absences – a cleaner calls in sick.
 *
 * Two ways in:
 *  - Integration: another system (SMS gateway, HR tool) sends `x-webhook-secret`.
 *  - Supervisor UI: logged-in supervisor session.
 *
 * Body: { "cleanerId": "liisa", "date"?: "YYYY-MM-DD", "reason"?: string, "source"?: "sms" | "webhook" | "ui" }
 * Records the absence and returns a *proposed* plan. Nothing is changed until the supervisor
 * accepts it (POST /api/plan).
 */
export async function POST(req: Request) {
  try {
    const viaWebhook = hasValidWebhookSecret(req);
    const actor = viaWebhook ? "webhook" : (await requireSupervisor()).userId;

    const body = await req.json().catch(() => {
      throw new HttpError(400, "Pyynnön runko ei ole JSONia");
    });
    const cleanerId = parseId(body.cleanerId, "cleanerId");
    const date = parseDate(body.date, pickDemoDate(todayInHelsinki()));
    const source = viaWebhook ? (body.source === "sms" ? "sms" : "webhook") : body.source === "sms" ? "sms" : "ui";
    const reason = typeof body.reason === "string" ? body.reason.slice(0, 200) : null;

    const db = createAdminClient();
    await recordAbsence(db, cleanerId, date, source, reason, actor);
    const plan = await previewPlan(db, cleanerId, date);
    return NextResponse.json({ plan }, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
