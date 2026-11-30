"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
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
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [live, setLive] = useState<"connecting" | "live" | "offline">("connecting");
  const knownIds = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    const db = createClient("cleaner");
    const [v, c, me] = await Promise.all([
      // RLS already limits this to the cleaner's own visits; the explicit filter is a second safeguard
      db.from("visits").select("*").eq("date", date).eq("cleaner_id", cleanerId).order("start_time"),
      db.from("customers").select("*"),
      db.from("cleaners").select("name").eq("id", cleanerId).single(),
    ]);
    // A failed query must never look like "no visits today"
    if (v.error || c.error || me.error) {
      setLoadError(true);
      return;
    }
    const next = (v.data ?? []).map((r) => visitViewFromRow(r as VisitRow));
    // Highlight visits that appeared after the first load
    if (knownIds.current) setFresh(new Set(next.filter((x) => !knownIds.current!.has(x.id)).map((x) => x.id)));
    knownIds.current = new Set(next.map((x) => x.id));
    setVisits(next);
    setCustomers(new Map((c.data ?? []).map((r) => [r.id, customerFromRow(r as CustomerRow)])));
    setName(me.data?.name ?? "");
    setLoadError(false);
    setLoaded(true);
  }, [cleanerId, date]);

  useEffect(() => {
    const db = createClient("cleaner");
    const channel = db
      .channel("own-visits")
      .on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load())
      // Load when the subscription is live, so no change between load and subscribe is missed.
      // If realtime cannot connect (blocked websocket, proxy), still load once and say so.
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setLive("live");
          load();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setLive("offline");
          load();
        }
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

        {loadError && (
          <div role="alert" className="mt-6 rounded-xl bg-signal-soft p-4 text-sm text-signal">
            Keikkoja ei saatu ladattua. Tarkista verkkoyhteys.{" "}
            <button onClick={load} className="font-semibold underline">
              Yritä uudelleen
            </button>
          </div>
        )}
        {live === "offline" && !loadError && (
          <p className="mt-6 rounded-xl bg-signal-soft p-3 text-sm text-signal">
            Reaaliaikainen päivitys ei ole käytössä. Päivitä sivu nähdäksesi muutokset.
          </p>
        )}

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
                  <span className="text-sm text-muted">{(v.durationMin / 60).toLocaleString("fi-FI")} h</span>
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
          {!loaded && !loadError && <li className="p-6 text-center text-muted">Ladataan keikkoja…</li>}
          {loaded && visits.length === 0 && (
            <li className="rounded-xl border border-line bg-surface p-6 text-center text-muted">Ei keikkoja tänään.</li>
          )}
        </ol>
        {live === "live" && (
          <p className="mt-8 text-center text-xs text-muted">Näkymä päivittyy itsestään, kun työnjohto hyväksyy muutoksen.</p>
        )}
      </main>
    </div>
  );
}
