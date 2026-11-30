import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { todayInHelsinki } from "@/lib/db/repo";
import { pickDemoDate } from "@/lib/demo/generate";
import { getSession } from "@/lib/supabase/server";
import CleanerDay from "./cleaner-day";

async function CleanerPageContent() {
  // Request-time page: "today" must be read per request, not frozen at build time
  await connection();
  const session = await getSession("cleaner");
  if (!session?.cleanerId) redirect("/login");
  return <CleanerDay cleanerId={session.cleanerId} date={pickDemoDate(todayInHelsinki())} />;
}

export default function CleanerPage() {
  return (
    <Suspense fallback={<p className="p-8 text-muted">Ladataan…</p>}>
      <CleanerPageContent />
    </Suspense>
  );
}
