// npm run seed  -> wipes and regenerates the demo data in the Supabase project from .env.local
import { createClient } from "@supabase/supabase-js";
import { resetDemo, todayInHelsinki } from "../src/lib/db/repo";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL ja SUPABASE_SERVICE_ROLE_KEY puuttuvat .env.local-tiedostosta");
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });
resetDemo(db, todayInHelsinki())
  .then((r) => console.log(`Valmis: demopäivä ${r.demoDate}, ${r.visits} keikkaa, ${r.customers} asiakasta`))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
