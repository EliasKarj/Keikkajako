"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { customerFromRow, type CustomerRow, type VisitRow } from "@/lib/db/mappers";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, fmtTime } from "@/lib/planner/time";
import type { Customer } from "@/lib/planner/types";
import { visitViewFromRow, type VisitView } from "@/lib/view";
import { Avatar, IconCheck, buttonClass } from "../ui";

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
export default function CleanerDay({
  cleanerId,
  date,
  weekend = false,
}: {
  cleanerId: string;
  date: string;
  /** On weekends the demo shows the next working day */
  weekend?: boolean;
}) {
  const router = useRouter();
  const [visits, setVisits] = useState<VisitView[]>([]);
  const [customers, setCustomers] = useState<Map<string, Customer>>(new Map());
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [live, setLive] = useState<"connecting" | "live" | "offline">("connecting");
  const knownIds = useRef<Set<string> | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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
    // Show the day straight away; realtime only keeps it fresh afterwards
    queueMicrotask(load);
    const channel = db
      .channel("own-visits")
      .on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load())
      // Load again when the subscription is (re)connected, so no change made meanwhile is missed.
      // If realtime cannot connect (blocked websocket, proxy), say so; polling below still updates.
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setLive("live");
          load();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setLive("offline");
        }
      });
    // Phones pause background tabs and drop the websocket without telling the page: catch up when
    // the page is shown again, and poll while visible as a safety net.
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const poll = setInterval(onVisible, 15_000);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      db.removeChannel(channel);
    };
  }, [load]);

  /** Normal workflow: start or complete a visit. The server checks the rules; we reload after. */
  async function progress(visitId: string, action: "start" | "complete") {
    setActing(visitId);
    setActionError(null);
    try {
      const res = await fetch("/api/visits/progress", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ visitId, action }),
      });
      if (!res.ok) setActionError((await res.json()).error ?? "Virhe");
      await load();
    } catch {
      setActionError("Yhteys katkesi. Yritä uudelleen.");
    } finally {
      setActing(null);
    }
  }

  /** The substitute's answer to a request (K/E) */
  async function answer(visitId: string, accept: boolean) {
    setActing(visitId);
    setActionError(null);
    try {
      const res = await fetch("/api/visits/respond", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ visitId, kind: "consent", accept, as: "cleaner" }),
      });
      if (!res.ok) setActionError((await res.json()).error ?? "Virhe");
      await load();
    } catch {
      setActionError("Yhteys katkesi. Yritä uudelleen.");
    } finally {
      setActing(null);
    }
  }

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
              {fmtDate(date)}, {visits.filter((v) => v.status === "done").length}/{visits.length} keikkaa tehty
            </p>
          </div>
        </div>

        {weekend && (
          <p className="mt-6 rounded-xl bg-signal-soft p-3 text-sm text-signal">
            Tänään on viikonloppu, joten näet seuraavan arkipäivän keikat. Voit kokeilla kaikkea normaalisti.
          </p>
        )}
        {actionError && (
          <p role="alert" className="mt-6 rounded-xl bg-signal-soft p-3 text-sm font-medium text-signal">
            {actionError}
          </p>
        )}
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
            Reaaliaikainen yhteys ei ole käytössä. Näkymä päivittyy silti 15 sekunnin välein.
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
                className={`rounded-xl border p-4 ${
                  v.status === "done" ? "border-line bg-bg" : isNew || v.status === "in_progress" ? "enter border-primary bg-surface" : "border-line bg-surface"
                }`}
              >
                {isNew && (
                  <span className="mb-2 inline-block rounded-md bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">
                    Uusi keikka: sijaisuus
                  </span>
                )}
                {v.status === "in_progress" && (
                  <span className="mb-2 ml-1 inline-block rounded-md bg-primary px-2 py-0.5 text-xs font-semibold text-white">
                    Käynnissä klo {v.startedAt} alkaen
                  </span>
                )}
                <div className="flex items-baseline justify-between gap-3">
                  <span className={`text-xl font-semibold ${v.status === "done" ? "text-muted" : ""}`}>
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
                  {v.needsDoorConfirmation && v.status === "scheduled" && (
                    <li className="rounded-md bg-signal-soft px-2 py-1 font-medium text-signal">
                      Odota, että työnjohto vahvistaa oven avauksen
                    </li>
                  )}
                </ul>
                <div className="mt-3">
                  {v.pendingConsent && (
                    <div className="space-y-2 rounded-lg bg-primary-soft p-3">
                      <p className="text-sm font-medium">
                        Työnjohto kysyy: pystytkö ottamaan tämän sijaiskeikan? Se on sovitun päiväsi ulkopuolella.
                      </p>
                      <div className="flex gap-2">
                        <button onClick={() => answer(v.id, true)} disabled={acting !== null} className={`${buttonClass("primary")} flex-1`}>
                          Otan keikan
                        </button>
                        <button onClick={() => answer(v.id, false)} disabled={acting !== null} className={`${buttonClass("secondary")} flex-1`}>
                          En pysty
                        </button>
                      </div>
                    </div>
                  )}
                  {v.status === "scheduled" && !v.pendingConsent && (
                    <button
                      onClick={() => progress(v.id, "start")}
                      disabled={acting !== null || visits.some((x) => x.status === "in_progress")}
                      className={`${buttonClass("secondary", "lg")} w-full`}
                    >
                      {acting === v.id ? "Tallennetaan…" : "Aloita keikka"}
                    </button>
                  )}
                  {v.status === "in_progress" && (
                    <button onClick={() => progress(v.id, "complete")} disabled={acting !== null} className={`${buttonClass("primary", "lg")} w-full`}>
                      {acting === v.id ? "Tallennetaan…" : "Merkitse valmiiksi"}
                    </button>
                  )}
                  {v.status === "done" && (
                    <p className="flex items-center gap-1.5 text-sm font-medium text-primary">
                      <IconCheck /> Valmis klo {v.completedAt}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
          {!loaded && !loadError && <li className="p-6 text-center text-muted">Ladataan keikkoja…</li>}
          {loaded && visits.length === 0 && (
            <li className="rounded-xl border border-line bg-surface p-6 text-center text-muted">{weekend ? "Ei keikkoja tälle päivälle." : "Ei keikkoja tänään."}</li>
          )}
        </ol>
        {live === "live" && (
          <p className="mt-8 text-center text-xs text-muted">Näkymä päivittyy itsestään, kun työnjohto hyväksyy muutoksen.</p>
        )}
      </main>
    </div>
  );
}
