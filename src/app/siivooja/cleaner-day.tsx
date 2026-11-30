"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { customerFromRow, type CustomerRow, type VisitRow } from "@/lib/db/mappers";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, fmtTime } from "@/lib/planner/time";
import type { Customer } from "@/lib/planner/types";
import { visitViewFromRow, type VisitView } from "@/lib/view";

const ACCESS: Record<Customer["access"], string> = {
  key_office: "Avain toimistolta",
  door_code: "Ovikoodi asiakaskortissa",
  customer_opens: "Asiakas avaa oven",
};

/**
 * The cleaner's phone view. Reads only through RLS (the database returns only this cleaner's
 * visits) and listens to Supabase Realtime, so a visit accepted by the supervisor appears here
 * without reloading.
 */
export default function CleanerDay({ cleanerId, date }: { cleanerId: string; date: string }) {
  const router = useRouter();
  const [visits, setVisits] = useState<VisitView[]>([]);
  const [customers, setCustomers] = useState<Map<string, Customer>>(new Map());
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const db = createClient("cleaner");
    const [v, c, me] = await Promise.all([
      // RLS already limits this to the cleaner's own visits; the explicit filter is a second safeguard
      db.from("visits").select("*").eq("date", date).eq("cleaner_id", cleanerId).order("start_time"),
      db.from("customers").select("*"),
      db.from("cleaners").select("name").eq("id", cleanerId).single(),
    ]);
    const next = (v.data ?? []).map((r) => visitViewFromRow(r as VisitRow));
    setVisits((prev) => {
      const known = new Set(prev.map((x) => x.id));
      if (prev.length > 0) setFresh(new Set(next.filter((x) => !known.has(x.id)).map((x) => x.id)));
      return next;
    });
    setCustomers(new Map((c.data ?? []).map((r) => [r.id, customerFromRow(r as CustomerRow)])));
    setName(me.data?.name ?? "");
  }, [cleanerId, date]);

  useEffect(() => {
    const db = createClient("cleaner");
    const channel = db
      .channel("own-visits")
      .on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load())
      // Load once the subscription is live, so no change between load and subscribe is missed
      .subscribe((status) => {
        if (status === "SUBSCRIBED") load();
      });
    return () => {
      db.removeChannel(channel);
    };
  }, [load]);

  async function logout() {
    await createClient("cleaner").auth.signOut({ scope: "local" });
    router.push("/login");
    router.refresh();
  }

  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <header className="flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold">{name || "Omat keikat"}</h1>
          <p className="text-muted">{fmtDate(date)}</p>
        </div>
        <button onClick={logout} className="min-h-11 px-2 text-sm font-semibold text-muted underline">
          Kirjaudu ulos
        </button>
      </header>

      <ol className="mt-8 space-y-6">
        {visits.map((v) => {
          const c = customers.get(v.customerId);
          if (!c) return null;
          const isNew = fresh.has(v.id) || (v.originalCleanerId !== null && v.originalCleanerId !== v.cleanerId);
          return (
            <li key={v.id} className={`border-l-4 pl-4 ${isNew ? "enter border-sub" : "border-ink"}`}>
              {isNew && <div className="text-sm font-semibold text-sub">Uusi keikka – sijaisuus</div>}
              <div className="text-2xl font-bold tabular-nums">
                {fmtTime(v.startMin)}–{fmtTime(v.startMin + v.durationMin)}
              </div>
              <div className="text-lg">
                {c.name}, {c.district}
              </div>
              <ul className="mt-1 text-sm">
                <li>{ACCESS[c.access]}</li>
                {c.hasPets && <li>Kotona lemmikkejä</li>}
                {c.petAllergy && <li className="font-semibold">Allergikkokoti: ei suoraan lemmikkitaloudesta</li>}
                {v.needsDoorConfirmation && (
                  <li className="font-semibold text-signal">Odota, että työnjohto vahvistaa oven avauksen</li>
                )}
              </ul>
            </li>
          );
        })}
        {visits.length === 0 && <li className="text-muted">Ei keikkoja tänään.</li>}
      </ol>
      <p className="mt-10 text-sm text-muted">Näkymä päivittyy itsestään, kun työnjohto hyväksyy muutoksen.</p>
    </main>
  );
}
