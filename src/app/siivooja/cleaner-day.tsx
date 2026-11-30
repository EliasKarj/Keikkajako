"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { customerFromRow, type CustomerRow, type VisitRow } from "@/lib/db/mappers";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, fmtTime } from "@/lib/planner/time";
import type { Customer } from "@/lib/planner/types";
import { visitViewFromRow, type VisitView } from "@/lib/view";
import { Avatar, LogoMark, buttonClass } from "../ui";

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
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <LogoMark className="h-6 w-6" />
            <span className="font-semibold">Omat keikat</span>
          </div>
          <button onClick={logout} className={buttonClass("ghost")}>
            Kirjaudu ulos
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 py-6">
        <div className="flex items-center gap-3">
          <Avatar name={name || "?"} tone="primary" />
          <div>
            <h1 className="text-xl font-semibold">{name}</h1>
            <p className="text-sm text-muted">
              {fmtDate(date)}, {visits.length} {visits.length === 1 ? "keikka" : "keikkaa"}
            </p>
          </div>
        </div>

        <ol className="mt-6 space-y-3">
          {visits.map((v) => {
            const c = customers.get(v.customerId);
            if (!c) return null;
            const isNew = fresh.has(v.id) || (v.originalCleanerId !== null && v.originalCleanerId !== v.cleanerId);
            return (
              <li
                key={v.id}
                className={`rounded-xl border bg-surface p-4 ${isNew ? "enter border-primary" : "border-line"}`}
              >
                {isNew && (
                  <span className="mb-2 inline-block rounded-md bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">
                    Uusi keikka: sijaisuus
                  </span>
                )}
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-xl font-semibold">
                    {fmtTime(v.startMin)}–{fmtTime(v.startMin + v.durationMin)}
                  </span>
                  <span className="text-sm text-muted">{v.durationMin / 60} h</span>
                </div>
                <div className="mt-0.5">
                  {c.name}, {c.district}
                </div>
                <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                  <li className="text-muted">{ACCESS[c.access]}</li>
                  {c.hasPets && <li className="text-muted">Kotona lemmikkejä</li>}
                  {c.petAllergy && <li className="font-medium">Allergikkokoti: ei suoraan lemmikkitaloudesta</li>}
                  {v.needsDoorConfirmation && (
                    <li className="rounded-md bg-signal-soft px-2 py-1 font-medium text-signal">
                      Odota, että työnjohto vahvistaa oven avauksen
                    </li>
                  )}
                </ul>
              </li>
            );
          })}
          {visits.length === 0 && <li className="rounded-xl border border-line bg-surface p-6 text-center text-muted">Ei keikkoja tänään.</li>}
        </ol>
        <p className="mt-8 text-center text-xs text-muted">Näkymä päivittyy itsestään, kun työnjohto hyväksyy muutoksen.</p>
      </main>
    </div>
  );
}
