// npm run check:rls -> logs in as each demo user with the PUBLIC key and counts what RLS lets them see.
// Expected: supervisor sees all visits, Sanna only her own.
import { createClient } from "@supabase/supabase-js";
import { DEMO_USERS } from "../src/lib/db/repo";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

async function main() {
  for (const u of Object.values(DEMO_USERS)) {
    const db = createClient(url, anon, { auth: { persistSession: false } });
    const { data: auth, error } = await db.auth.signInWithPassword({ email: u.email, password: u.password });
    if (error) {
      console.log(u.email, "LOGIN FAILED:", error.message);
      continue;
    }
    const profile = await db.from("profiles").select("role, cleaner_id").eq("user_id", auth.user.id).maybeSingle();
    const all = await db.from("visits").select("cleaner_id");
    const byCleaner: Record<string, number> = {};
    for (const v of all.data ?? []) byCleaner[v.cleaner_id ?? "null"] = (byCleaner[v.cleaner_id ?? "null"] ?? 0) + 1;
    const rpc = await db.rpc("app_role");
    console.log(`\n${u.email}`);
    console.log("  profile:", profile.data, profile.error?.message ?? "");
    console.log("  app_role():", rpc.data, rpc.error?.message ?? "");
    console.log("  visits visible:", all.data?.length, all.error?.message ?? "", byCleaner);
  }
  const anonDb = createClient(url, anon, { auth: { persistSession: false } });
  const a = await anonDb.from("visits").select("id");
  console.log("\nnot logged in: visits visible:", a.data?.length, a.error?.message ?? "");
}
main();
