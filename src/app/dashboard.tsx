"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, fmtTime } from "@/lib/planner/time";
import type { Cleaner, Customer, Plan } from "@/lib/planner/types";
import type { OutboxView, VisitView } from "@/lib/view";
import PlanPanel from "./plan-panel";
import Timeline from "./timeline";

interface Props {
  date: string;
  cleaners: Cleaner[];
  customers: Customer[];
  visits: VisitView[];
  outbox: OutboxView[];
  absentIds: string[];
}

const SCENARIO_CLEANER = "liisa";
const CHANNEL: Record<OutboxView["channel"], string> = { sms: "Tekstiviesti", email: "Sähköposti", internal: "Siivoojalle" };

export default function Dashboard({ date, cleaners, customers, visits, outbox, absentIds }: Props) {
  const router = useRouter();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(SCENARIO_CLEANER);
  const [justSaved, setJustSaved] = useState(false);

  const customerById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const visitById = useMemo(() => new Map(visits.map((v) => [v.id, v])), [visits]);
  const cleanerName = (id: string | null) => cleaners.find((c) => c.id === id)?.name ?? "–";

  const openFor = (id: string) =>
    visits.filter((v) => v.date === date && v.cleanerId === id && v.status === "scheduled").length;
  const pendingAbsent = absentIds.filter((id) => openFor(id) > 0);
  const waiting = visits.filter((v) => v.status === "needs_reschedule");
  const scenarioDone = absentIds.includes(SCENARIO_CLEANER) && openFor(SCENARIO_CLEANER) === 0;

  async function call(url: string, init?: RequestInit) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { headers: { "content-type": "application/json" }, ...init });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Virhe");
      return json;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Virhe");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function reportSick(cleanerId: string, source: "sms" | "ui") {
    const json = await call("/api/absences", {
      method: "POST",
      body: JSON.stringify({ cleanerId, date, source, reason: source === "sms" ? "Tekstiviesti klo 6.45: sairas" : null }),
    });
    if (json) {
      setPlan(json.plan);
      router.refresh();
    }
  }

  async function showPlan(cleanerId: string) {
    const json = await call(`/api/plan?cleanerId=${cleanerId}&date=${date}`);
    if (json) setPlan(json.plan);
  }

  async function accept() {
    if (!plan) return;
    const json = await call("/api/plan", {
      method: "POST",
      body: JSON.stringify({ cleanerId: plan.absentCleanerId, date }),
    });
    if (json) {
      setPlan(null);
      setJustSaved(true);
      router.refresh();
    }
  }

  async function reset() {
    if (await call("/api/demo/reset", { method: "POST" })) {
      setPlan(null);
      setJustSaved(false);
      router.refresh();
    }
  }

  async function logout() {
    await createClient("supervisor").auth.signOut({ scope: "local" });
    router.push("/login");
    router.refresh();
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold leading-none sm:text-5xl">Keikkajako</h1>
          <p className="mt-2 text-lg text-muted">Työnjohto · {fmtDate(date)}</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <a
            href="/siivooja"
            target="_blank"
            rel="noopener"
            className="press inline-flex min-h-11 items-center border-2 border-ink px-3 font-semibold"
          >
            Avaa Sannan puhelinnäkymä ↗
          </a>
          <button onClick={reset} disabled={busy} className="press min-h-11 border-2 border-ink px-3 font-semibold">
            Nollaa demo
          </button>
          <button onClick={logout} className="press min-h-11 px-3 font-semibold text-muted underline">
            Kirjaudu ulos
          </button>
        </div>
      </header>

      {/* Guided entry for the reviewer */}
      {!plan && !scenarioDone && pendingAbsent.length === 0 && (
        <section className="mt-8 bg-ink p-6 text-paper sm:p-8">
          <p className="text-lg">Klo 6.45 Liisa lähettää tekstiviestin: hän on sairas. Hänellä on tänään kolme keikkaa.</p>
          <button
            onClick={() => reportSick(SCENARIO_CLEANER, "sms")}
            disabled={busy}
            className="press mt-4 min-h-11 bg-signal px-5 py-3 text-lg font-semibold text-white hover:bg-paper hover:text-ink"
          >
            {busy ? "Lasketaan…" : "Vastaanota Liisan sairastumisilmoitus"}
          </button>
          <p className="mt-3 text-sm">
            Viesti tulee rajapinnan kautta samalla tavalla kuin oikeasta tekstiviestipalvelusta (POST /api/absences).
          </p>
        </section>
      )}

      {pendingAbsent.length > 0 && !plan && (
        <section className="mt-8 border-l-4 border-signal pl-4">
          {pendingAbsent.map((id) => (
            <p key={id} className="flex flex-wrap items-center gap-3">
              <span>
                <b>{cleanerName(id)}</b> on sairas, {openFor(id)} keikkaa ilman tekijää.
              </span>
              <button onClick={() => showPlan(id)} disabled={busy} className="press min-h-11 bg-ink px-4 font-semibold text-paper">
                Näytä ehdotus
              </button>
            </p>
          ))}
        </section>
      )}

      {justSaved && !plan && (
        <p role="status" className="pulse-once mt-8 inline-block bg-ok px-4 py-2 font-semibold text-white">
          Suunnitelma tallennettu. Sijaiset näkevät keikat puhelimessaan, ja viestit ovat alla.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-6 font-semibold text-signal">
          {error}
          {error.startsWith("Kirjaudu") && (
            <>
              {" "}
              <a href="/login" className="underline">
                Kirjaudu uudelleen
              </a>
            </>
          )}
        </p>
      )}

      <div className={`mt-10 grid gap-10 ${plan ? "lg:grid-cols-[1fr_26rem]" : ""}`}>
        <section aria-label="Päivän keikat">
          <h2 className="mb-3 text-xl font-bold">Päivän keikat</h2>
          <Timeline
            date={date}
            cleaners={cleaners}
            customers={customerById}
            visits={visits}
            absentIds={absentIds}
            cleanerName={cleanerName}
          />
          <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
            <span><span className="stripe mr-1 inline-block h-3 w-5 border-2 border-signal align-middle" />ilman tekijää</span>
            <span><span className="mr-1 inline-block h-3 w-5 bg-sub align-middle" />sijainen</span>
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3 text-sm">
            <label htmlFor="sick" className="font-semibold">Merkitse sairaaksi</label>
            <select
              id="sick"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className="min-h-11 border-2 border-ink bg-white px-2"
            >
              {cleaners.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button onClick={() => reportSick(selected, "ui")} disabled={busy} className="press min-h-11 border-2 border-ink px-3 font-semibold">
              Laske ehdotus
            </button>
          </div>
        </section>

        {plan && (
          <aside>
            <PlanPanel
              plan={plan}
              visits={visitById}
              customers={customerById}
              cleanerName={cleanerName}
              onAccept={accept}
              onCancel={() => setPlan(null)}
              busy={busy}
            />
          </aside>
        )}
      </div>

      {waiting.length > 0 && (
        <section className="mt-12">
          <h2 className="text-xl font-bold">Siirrot odottavat asiakkaan vastausta</h2>
          <ul className="mt-3 space-y-1">
            {waiting.map((v) => {
              const c = customerById.get(v.customerId)!;
              return (
                <li key={v.id}>
                  <b>{c.name}</b>, {c.district}: {fmtDate(v.date)} klo {fmtTime(v.startMin)}, {cleanerName(v.cleanerId)}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {outbox.length > 0 && (
        <section className="mt-12">
          <h2 className="text-xl font-bold">Lähtevät viestit</h2>
          <p className="text-sm text-muted">Demossa viestejä ei lähetetä. Näin ne näkyisivät vastaanottajalle.</p>
          <ul className="mt-4 grid gap-6 md:grid-cols-2">
            {outbox.map((m, i) => (
              <li key={m.id} className="enter" style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}>
                <div className="text-sm text-muted">
                  {CHANNEL[m.channel]} → {m.recipient}
                </div>
                <p className="mt-1">{m.body}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
