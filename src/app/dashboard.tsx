"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, fmtTime, isoWeekday } from "@/lib/planner/time";
import { planSignature } from "@/lib/planner/planner";
import type { Cleaner, Customer, Plan } from "@/lib/planner/types";
import type { OutboxView, VisitView } from "@/lib/view";
import PlanPanel from "./plan-panel";
import Timeline from "./timeline";
import { Avatar, Card, CardHeader, IconCheck, IconMail, IconSms, IconUser, LogoMark, buttonClass } from "./ui";

interface Props {
  date: string;
  cleaners: Cleaner[];
  customers: Customer[];
  visits: VisitView[];
  outbox: OutboxView[];
  absentIds: string[];
}

const SCENARIO_CLEANER = "liisa";
const WEEKDAYS = ["", "Maanantai", "Tiistai", "Keskiviikko", "Torstai", "Perjantai", "Lauantai", "Sunnuntai"];
const CHANNEL = {
  sms: { label: "Tekstiviesti", Icon: IconSms },
  email: { label: "Sähköposti", Icon: IconMail },
  internal: { label: "Siivoojalle", Icon: IconUser },
} as const;

const NUMBER_WORDS = ["nolla", "yksi", "kaksi", "kolme", "neljä", "viisi", "kuusi", "seitsemän", "kahdeksan", "yhdeksän"];
const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const longDate = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return `${WEEKDAYS[isoWeekday(date)]} ${d}.${m}.${y}`;
};

export default function Dashboard({ date, cleaners, customers, visits, outbox, absentIds }: Props) {
  const router = useRouter();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(SCENARIO_CLEANER);

  // Normal workflow: cleaners start and complete visits on their phones; refresh the board live
  useEffect(() => {
    const db = createClient("supervisor");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = db
      .channel("board")
      .on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => router.refresh(), 300);
      })
      .subscribe();
    return () => {
      clearTimeout(timer);
      db.removeChannel(channel);
    };
  }, [router]);

  const customerById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const visitById = useMemo(() => new Map(visits.map((v) => [v.id, v])), [visits]);
  const cleanerName = (id: string | null) => cleaners.find((c) => c.id === id)?.name ?? "–";

  const openFor = (id: string) =>
    visits.filter((v) => v.date === date && v.cleanerId === id && v.status === "scheduled").length;
  const pendingAbsent = absentIds.filter((id) => openFor(id) > 0);
  const waiting = visits.filter((v) => v.status === "needs_reschedule");
  const scenarioReported = absentIds.includes(SCENARIO_CLEANER);
  const scenarioDone = scenarioReported && openFor(SCENARIO_CLEANER) === 0;
  const doneCount = visits.filter((v) => v.date === date && v.status === "done").length;
  const workingCount = cleaners.filter((c) => c.workDays.includes(isoWeekday(date)) && !absentIds.includes(c.id)).length;
  const todayCount = visits.filter((v) => v.date === date && v.status !== "needs_reschedule").length;

  // Guided demo: 1 = report, 2 = review, 3 = done
  const step = scenarioDone ? 3 : scenarioReported || plan?.absentCleanerId === SCENARIO_CLEANER ? 2 : 1;

  async function call(url: string, init?: RequestInit) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { headers: { "content-type": "application/json" }, ...init });
      const json = await res.json();
      if (res.status === 409 && json.plan) {
        // The situation changed after the preview: show the fresh plan instead of writing the old one
        setPlan(json.plan);
        setError(json.error);
        return null;
      }
      if (!res.ok) throw new Error(json.error ?? "Virhe");
      return json;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Virhe");
      return null;
    } finally {
      setBusy(false);
    }
  }

  /** The guided scenario: an incoming SMS is a real notice, so it is recorded at once. */
  async function receiveSms(cleanerId: string) {
    const json = await call("/api/absences", {
      method: "POST",
      body: JSON.stringify({ cleanerId, date, source: "sms", reason: "Tekstiviesti klo 6.45: sairas" }),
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
      body: JSON.stringify({ cleanerId: plan.absentCleanerId, date, signature: planSignature(plan) }),
    });
    if (json) {
      setPlan(null);
      router.refresh();
    }
  }

  async function reset() {
    if (await call("/api/demo/reset", { method: "POST" })) {
      setPlan(null);
      router.refresh();
    }
  }

  async function logout() {
    await createClient("supervisor").auth.signOut({ scope: "local" });
    router.push("/login");
    router.refresh();
  }

  const steps = [{ title: "Sairastumisilmoitus" }, { title: "Ehdotus" }, { title: "Hyväksyntä" }];

  // The headline is the status of the morning in one sentence
  const scenarioName = cleanerName(SCENARIO_CLEANER);
  const open = openFor(SCENARIO_CLEANER);
  const headline =
    step === 1
      ? `Klo 6.45 ${scenarioName} ilmoittaa olevansa sairas. Hänellä on tänään kolme keikkaa.`
      : step === 2
        ? `${scenarioName} on sairas. ${capitalize(numberWord(open))} ${open === 1 ? "keikka on" : "keikkaa on"} ilman tekijää.`
        : `${scenarioName.split(" ")[0]}n keikat on järjestetty. Viestit asiakkaille ja sijaisille ovat valmiina.`;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <LogoMark className="h-7 w-7" />
            <span className="text-lg font-semibold">Keikkajako</span>
            <span className="hidden h-5 w-px bg-line sm:block" />
            <span className="hidden text-sm text-muted sm:block">Työnjohto</span>
          </div>
          <div className="flex items-center gap-2">
            <a href="/siivooja" target="_blank" rel="noopener" className={buttonClass("secondary")}>
              <span className="hidden sm:inline">Avaa Sannan puhelinnäkymä</span>
              <span className="sm:hidden">Sanna</span>
              <span aria-hidden>↗</span>
            </a>
            <span className="hidden sm:block">
              <button onClick={reset} disabled={busy} className={buttonClass("ghost")}>
                Nollaa demo
              </button>
            </span>
            <span className="mx-1 hidden h-5 w-px bg-line md:block" />
            <div className="hidden items-center gap-2 md:flex">
              <Avatar name="Työn johtaja" />
              <span className="text-sm font-medium">Työnjohtaja</span>
            </div>
            <button onClick={logout} className={buttonClass("ghost")}>
              <span className="hidden sm:inline">Kirjaudu ulos</span>
              <span className="sm:hidden">Ulos</span>
            </button>
          </div>
        </div>
      </header>

      <section className="border-b border-line bg-surface">
        <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 sm:py-10">
          <p className="text-muted">
            {longDate(date)}. Työssä {workingCount} siivoojaa, {doneCount}/{todayCount} keikkaa tehty.
          </p>
          <h1 aria-live="polite" className="mt-2 max-w-4xl text-3xl leading-[1.15] font-semibold text-balance sm:text-[2.6rem]">
            {headline}
          </h1>
          <div className="mt-8 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            {/* The demo really is a sequence, so the steps are numbered */}
            <ol className="flex flex-wrap gap-x-8 gap-y-3" aria-label="Demon vaiheet">
              {steps.map((st, i) => {
                const n = i + 1;
                const done = n < step || step === 3;
                const current = n === step && step !== 3;
                return (
                  <li key={st.title} className="flex items-center gap-2.5" aria-current={current ? "step" : undefined}>
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                        done ? "bg-primary text-white" : current ? "bg-ink text-white" : "border border-line text-muted"
                      }`}
                    >
                      {done ? <IconCheck className="h-3.5 w-3.5" /> : n}
                    </span>
                    <span className={`text-sm ${current ? "font-semibold" : done ? "" : "text-muted"}`}>{st.title}</span>
                  </li>
                );
              })}
            </ol>
            <div className="shrink-0">
              {step === 1 && (
                <button onClick={() => receiveSms(SCENARIO_CLEANER)} disabled={busy} className={buttonClass("primary", "lg")}>
                  {busy ? "Lasketaan ehdotusta…" : "Vastaanota Liisan sairastumisilmoitus"}
                </button>
              )}
              {step === 2 && !plan && (
                <button onClick={() => showPlan(SCENARIO_CLEANER)} disabled={busy} className={buttonClass("primary", "lg")}>
                  Näytä ehdotus
                </button>
              )}
              {plan && step !== 3 && <p className="text-sm text-muted">Tarkista ehdotus ja hyväksy se oikealla.</p>}
              {step === 3 && (
                <button onClick={reset} disabled={busy} className={buttonClass("secondary", "lg")}>
                  Aloita demo alusta
                </button>
              )}
            </div>
          </div>
          {step === 1 && (
            <p className="mt-4 max-w-3xl text-sm text-muted">
              Normaalisti päivä etenee itsestään: siivoojat aloittavat ja kuittaavat keikat puhelimesta, ja eteneminen näkyy
              taulussa heti (kokeile Sannan puhelinnäkymässä). Sairastumisilmoitus tulee rajapinnan kautta samalla tavalla kuin
              oikeasta tekstiviestipalvelusta (<code>POST /api/absences</code>).
            </p>
          )}
        </div>
      </section>

      <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
        {error && (
          <p role="alert" className="rounded-lg bg-signal-soft px-4 py-3 text-sm font-medium text-signal">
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

        {pendingAbsent
          .filter((id) => id !== SCENARIO_CLEANER && !plan)
          .map((id) => (
            <div key={id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-signal-soft px-4 py-3">
              <p className="text-sm">
                <b>{cleanerName(id)}</b> on sairas: {openFor(id)} keikkaa ilman tekijää.
              </p>
              <button onClick={() => showPlan(id)} disabled={busy} className={buttonClass("dark")}>
                Näytä ehdotus
              </button>
            </div>
          ))}

        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="min-w-0 space-y-6">
            <Card>
              <CardHeader
                title="Päivän keikat"
                sub={
                  <span className="flex flex-wrap gap-x-4 gap-y-1">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="stripe inline-block h-3 w-4 rounded-sm border border-signal" />
                      ilman tekijää
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-3 w-4 rounded-sm bg-primary" />
                      sijainen
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-3 w-4 rounded-sm border-2 border-primary bg-primary-soft" />
                      käynnissä
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-3 w-4 rounded-sm border border-line bg-bg" />
                      valmis
                    </span>
                  </span>
                }
              >
                <div className="flex items-center gap-2">
                  <label htmlFor="sick" className="hidden text-sm whitespace-nowrap text-muted sm:block">
                    Merkitse sairaaksi
                  </label>
                  <select
                    id="sick"
                    value={selected}
                    onChange={(e) => setSelected(e.target.value)}
                    className="min-h-10 rounded-lg border border-line bg-surface px-2 text-sm"
                  >
                    {cleaners.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <button onClick={() => showPlan(selected)} disabled={busy} className={buttonClass("secondary")}>
                    Laske ehdotus
                  </button>
                </div>
              </CardHeader>
              <Timeline
                date={date}
                cleaners={cleaners}
                customers={customerById}
                visits={visits}
                absentIds={absentIds}
                cleanerName={cleanerName}
              />
            </Card>

            {waiting.length > 0 && (
              <section aria-labelledby="waiting-title">
                <h2 id="waiting-title" className="text-base font-semibold">
                  Siirrot odottavat asiakkaan vastausta
                </h2>
                <ul className="mt-3 divide-y divide-line border-y border-line">
                  {waiting.map((v) => {
                    const c = customerById.get(v.customerId)!;
                    return (
                      <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                        <span>
                          <b>{c.name}</b>, {c.district}
                        </span>
                        <span className="text-muted">
                          {v.cleanerId
                            ? `Ehdotettu ${fmtDate(v.date)} klo ${fmtTime(v.startMin)}, ${cleanerName(v.cleanerId)}`
                            : "Uusi aika sovitaan asiakkaan kanssa"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>

          <div className="space-y-6 xl:sticky xl:top-22">
            {plan ? (
              <PlanPanel
                plan={plan}
                visits={visitById}
                customers={customerById}
                cleanerName={cleanerName}
                onAccept={accept}
                onCancel={() => setPlan(null)}
                busy={busy}
              />
            ) : (
              <section aria-labelledby="outbox-title">
                <h2 id="outbox-title" className="text-base font-semibold">
                  Lähtevät viestit
                </h2>
                <p className="text-sm text-muted">Demossa viestejä ei lähetetä. Näin ne näkyisivät vastaanottajalle.</p>
                {outbox.length === 0 ? (
                  <p className="mt-6 text-sm text-muted">Ei viestejä vielä. Ne syntyvät, kun hyväksyt ehdotuksen.</p>
                ) : (
                  <ul className="mt-4 max-h-[70vh] space-y-4 overflow-y-auto pr-1">
                    {outbox.map((m) => {
                      const { label, Icon } = CHANNEL[m.channel];
                      const internal = m.channel === "internal";
                      return (
                        <li key={m.id}>
                          <div className="mb-1 flex items-center gap-1.5 text-xs text-muted">
                            <Icon />
                            <span>
                              {label}: <span className="font-medium text-ink">{m.recipient}</span>
                            </span>
                          </div>
                          <p
                            className={`rounded-xl rounded-tl-sm px-3.5 py-2.5 text-sm leading-relaxed ${
                              internal ? "bg-primary-soft" : "bg-surface"
                            }`}
                          >
                            {m.body}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
