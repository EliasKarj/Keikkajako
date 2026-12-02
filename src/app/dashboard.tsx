"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { DEMO_CLOCK_MIN } from "@/lib/demo/generate";
import { addDays, fmtDate, fmtTime, isoWeekday } from "@/lib/planner/time";
import { planSignature } from "@/lib/planner/planner";
import type { Cleaner, Customer, Plan } from "@/lib/planner/types";
import type { OutboxView, VisitView } from "@/lib/view";
import { substitutionReport, type AuditRow } from "@/lib/report";
import DemoDock from "./demo-dock";
import MoveDialog, { type MoveDraft } from "./move-dialog";
import PlanPanel from "./plan-panel";
import Timeline from "./timeline";
import WeekCharts from "./week-charts";
import SubstitutionReportCard from "./substitution-report";
import {
  Avatar,
  Card,
  CardHeader,
  IconMail,
  IconSms,
  IconUser,
  buttonClass,
} from "./ui";

interface Props {
  date: string;
  /** The real date. On weekends it differs from `date`, which is the next working day. */
  today: string;
  cleaners: Cleaner[];
  customers: Customer[];
  visits: VisitView[];
  outbox: OutboxView[];
  absentIds: string[];
  auditLog: AuditRow[];
}

const SCENARIO_CLEANER = "liisa";
const WEEKDAYS = [
  "",
  "Maanantai",
  "Tiistai",
  "Keskiviikko",
  "Torstai",
  "Perjantai",
  "Lauantai",
  "Sunnuntai",
];
const CHANNEL = {
  sms: { label: "Tekstiviesti", Icon: IconSms },
  email: { label: "Sähköposti", Icon: IconMail },
  internal: { label: "Siivoojalle", Icon: IconUser },
} as const;

/** Safety-net refresh interval while the page is visible (realtime normally updates sooner). */
const POLL_MS = 15_000;

/** "on Monday" etc., index = ISO weekday */
const WEEKDAY_ESSIVE = ["", "maanantaina", "tiistaina", "keskiviikkona", "torstaina", "perjantaina", "lauantaina", "sunnuntaina"];

const longDate = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return `${WEEKDAYS[isoWeekday(date)]} ${d}.${m}.${y}`;
};

export default function Dashboard({
  date,
  today: realToday,
  cleaners,
  customers,
  visits,
  outbox,
  absentIds,
  auditLog,
}: Props) {
  const router = useRouter();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(SCENARIO_CLEANER);
  const [viewDate, setViewDate] = useState(date);
  const [notice, setNotice] = useState<string | null>(null);
  const [move, setMove] = useState<MoveDraft | null>(null);

  // Normal workflow: cleaners start and complete visits on their phones; refresh the board live
  useEffect(() => {
    const db = createClient("supervisor");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 300);
    };
    const channel = db
      .channel("board")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "visits" },
        refresh,
      )
      // A sick call from outside (webhook) only adds an absence row, no visit changes
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "absences" },
        refresh,
      )
      // (Re)connected: fetch once, so nothing that changed while the connection was down is missed
      .subscribe((status) => {
        if (status === "SUBSCRIBED") refresh();
      });
    // Phones pause background tabs and drop the websocket without telling the page. Catch up when
    // the page is shown again, and poll as a safety net in case realtime is blocked (company proxy).
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, POLL_MS);
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      db.removeChannel(channel);
    };
  }, [router]);

  // The board shows the working week ahead: today plus the next four working days
  const weekDays = useMemo(() => {
    const days = [date];
    let d = date;
    while (days.length < 5) {
      d = addDays(d, 1);
      if (isoWeekday(d) <= 5) days.push(d);
    }
    return days;
  }, [date]);
  const isToday = viewDate === date;

  const customerById = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );
  const visitById = useMemo(
    () => new Map(visits.map((v) => [v.id, v])),
    [visits],
  );
  const cleanerName = (id: string | null) =>
    cleaners.find((c) => c.id === id)?.name ?? "–";
  const report = useMemo(() => substitutionReport(auditLog, date), [auditLog, date]);

  const openFor = (id: string) =>
    visits.filter(
      (v) => v.date === date && v.cleanerId === id && v.status === "scheduled",
    ).length;
  const pendingAbsent = absentIds.filter((id) => openFor(id) > 0);
  // Everything that waits for someone's answer: substitutes asked, and new times offered to customers
  const awaitingConsent = visits.filter((v) => v.pendingConsent);
  const awaitingCustomer = visits.filter(
    (v) => v.status === "needs_reschedule",
  );
  const awaitingCount = awaitingConsent.length + awaitingCustomer.length;
  const scenarioReported = absentIds.includes(SCENARIO_CLEANER);
  const scenarioDone = scenarioReported && openFor(SCENARIO_CLEANER) === 0;
  const doneCount = visits.filter(
    (v) => v.date === date && v.status === "done",
  ).length;
  const workingCount = cleaners.filter(
    (c) => c.workDays.includes(isoWeekday(date)) && !absentIds.includes(c.id),
  ).length;
  const todayCount = visits.filter(
    (v) => v.date === date && v.status !== "needs_reschedule",
  ).length;

  async function call(url: string, init?: RequestInit) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        headers: { "content-type": "application/json" },
        ...init,
      });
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
      body: JSON.stringify({
        cleanerId,
        date,
        source: "sms",
        reason: "Tekstiviesti klo 6.45: sairas",
      }),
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
      body: JSON.stringify({
        cleanerId: plan.absentCleanerId,
        date,
        signature: planSignature(plan),
      }),
    });
    if (json) {
      setPlan(null);
      router.refresh();
    }
  }

  async function respond(
    visitId: string,
    kind: "consent" | "customer",
    answer: boolean | "retry" | "cancel",
  ) {
    const body =
      typeof answer === "boolean"
        ? { visitId, kind, accept: answer }
        : { visitId, kind, action: answer };
    const json = await call("/api/visits/respond", {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (!json) return;
    const who = json.cleanerId ? cleanerName(json.cleanerId) : null;
    setNotice(
      {
        confirmed: "Sijainen vahvisti keikan. Asiakkaalle lähti viesti.",
        new_substitute: `Uusi sijainen: ${who}. Viesti lähti.`,
        rescheduled: `Muita sijaisia ei ole. Asiakkaalle ehdotettiin uutta aikaa${who ? ` (${who})` : ""}.`,
        booked: "Siirto vahvistettu. Siivoojalle lähti viesti.",
        new_proposal: "Asiakkaalle ehdotettiin seuraavaa vapaata aikaa.",
        no_slot:
          "Vapaata aikaa ei löytynyt viikon sisällä. Sovi aika asiakkaan kanssa.",
        cancelled: "Keikka peruttu. Asiakkaalle lähti vahvistus.",
      }[json.result as string] ?? null,
    );
    router.refresh();
  }

  /** Manual move, after the supervisor confirmed it in the dialog. Returns an error to show there. */
  async function saveMove(
    toCleanerId: string,
    toStartMin: number,
    cleanerAgreed: boolean,
  ): Promise<string | null> {
    if (!move) return null;
    const res = await fetch("/api/visits/move", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        visitId: move.visit.id,
        toCleanerId,
        toStartMin,
        fromCleanerId: move.visit.cleanerId,
        fromStartMin: move.visit.startMin,
        cleanerAgreed,
      }),
    }).catch(() => null);
    if (!res) return "Yhteys palvelimeen katkesi. Yritä uudelleen.";
    const json = await res.json().catch(() => ({}));
    if (res.status === 409) router.refresh();
    if (!res.ok) return json.error ?? "Siirto epäonnistui";
    const n = json.messages?.length ?? 0;
    setNotice(
      `Keikka siirretty: ${cleanerName(toCleanerId)} klo ${fmtTime(toStartMin)}.` +
        (n ? ` ${n} ${n === 1 ? "viesti lähti" : "viestiä lähti"}.` : ""),
    );
    setMove(null);
    router.refresh();
    return null;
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

  // The main view is work tracking: how far the day has progressed
  const today = visits.filter(
    (v) => v.date === date && v.status !== "needs_reschedule",
  );
  const inProgress = today.filter((v) => v.status === "in_progress").length;
  const upcoming = today.filter((v) => v.status === "scheduled").length;
  // On weekends the demo shows the next working day, so "today" would be wrong
  const isDemoToday = date === realToday;
  const dayWord = isDemoToday ? "tänään" : WEEKDAY_ESSIVE[isoWeekday(date)];
  const headline =
    doneCount === todayCount && todayCount > 0
      ? `Kaikki ${todayCount} keikkaa on tehty.`
      : `${todayCount} keikkaa ${dayWord}. ${doneCount} tehty, ${inProgress} käynnissä, ${upcoming} tulossa.`;
  const scenarioName = cleanerName(SCENARIO_CLEANER);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="text-lg font-semibold">Keikkajako</span>
            <span className="hidden h-5 w-px bg-line sm:block" />
            <span className="hidden text-sm text-muted sm:block">
              Työnjohto
            </span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="/siivooja"
              target="_blank"
              rel="noopener"
              className={buttonClass("secondary")}
            >
              <span className="hidden sm:inline">
                Avaa Sannan puhelinnäkymä
              </span>
              <span className="sm:hidden">Sanna</span>
              <span aria-hidden>↗</span>
            </a>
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
        <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8">
          <p className="text-muted">
            {longDate(date)}. Työssä {workingCount} siivoojaa.
          </p>
          {!isDemoToday && (
            <p className="mt-2 inline-block rounded-md bg-signal-soft px-3 py-1.5 text-sm font-medium text-signal">
              Tänään on viikonloppu, joten demo näyttää seuraavan arkipäivän. Kaikki toiminnot ovat kokeiltavissa.
            </p>
          )}
          <h1
            aria-live="polite"
            className="mt-1 text-2xl leading-tight font-semibold text-balance sm:text-3xl"
          >
            {headline}
          </h1>
          {todayCount > 0 && (
            <div
              className="mt-4 flex h-2 max-w-3xl overflow-hidden rounded-full bg-bg"
              role="img"
              aria-label={`${doneCount} tehty, ${inProgress} käynnissä, ${upcoming} tulossa`}
            >
              <span
                className="bg-primary"
                style={{ width: `${(doneCount / todayCount) * 100}%` }}
              />
              <span
                className="bg-primary-soft"
                style={{ width: `${(inProgress / todayCount) * 100}%` }}
              />
            </div>
          )}
        </div>
      </section>

      <main className="mx-auto max-w-[1440px] space-y-6 px-4 pt-6 pb-24 sm:px-6">
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-signal-soft px-4 py-3 text-sm font-medium text-signal"
          >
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

        {/* Exceptions appear only when there is one */}
        {pendingAbsent
          .filter((id) => plan?.absentCleanerId !== id)
          .map((id) => (
            <div
              key={id}
              role="alert"
              className="enter flex flex-wrap items-center justify-between gap-3 rounded-lg border-l-4 border-signal bg-signal-soft px-4 py-3"
            >
              <p>
                <b>{cleanerName(id)}</b> on ilmoittanut olevansa sairas.{" "}
                {openFor(id)} {openFor(id) === 1 ? "keikka on" : "keikkaa on"}{" "}
                ilman tekijää.
              </p>
              <button
                onClick={() => showPlan(id)}
                disabled={busy}
                className={buttonClass("dark")}
              >
                Näytä ehdotus sijaisista
              </button>
            </div>
          ))}

        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="min-w-0 space-y-6">
            <Card>
              <CardHeader
                title={
                  isToday
                    ? "Tämän päivän keikat"
                    : `Keikat ${fmtDate(viewDate)}`
                }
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
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-3 w-4 rounded-sm border border-dashed border-signal bg-surface" />
                      siirtoehdotus
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-3 w-4 rounded-sm border border-dashed border-primary bg-primary-soft" />
                      odottaa sijaisen vastausta
                    </span>
                  </span>
                }
              >
                {isToday && (
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="sick"
                      className="hidden text-sm whitespace-nowrap text-muted sm:block"
                    >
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
                    <button
                      onClick={() => showPlan(selected)}
                      disabled={busy}
                      className={buttonClass("secondary")}
                    >
                      Laske ehdotus
                    </button>
                  </div>
                )}
              </CardHeader>
              <div
                role="tablist"
                aria-label="Päivä"
                className="flex overflow-x-auto border-b border-line px-3"
              >
                {weekDays.map((d) => {
                  const n = visits.filter(
                    (v) => v.date === d && v.cleanerId,
                  ).length;
                  const active = d === viewDate;
                  return (
                    <button
                      key={d}
                      role="tab"
                      aria-selected={active}
                      onClick={() => setViewDate(d)}
                      className={`min-h-11 shrink-0 border-b-2 px-3 py-2 text-left text-sm ${
                        active
                          ? "border-primary font-semibold text-ink"
                          : "border-transparent text-muted hover:text-ink"
                      }`}
                    >
                      {d === date && isDemoToday ? "Tänään" : fmtDate(d)}
                      <span className="block text-xs font-normal text-muted">
                        {n} keikkaa
                      </span>
                    </button>
                  );
                })}
              </div>
              <Timeline
                date={viewDate}
                cleaners={cleaners}
                customers={customerById}
                visits={visits}
                absentIds={isToday ? absentIds : []}
                isToday={isToday}
                cleanerName={cleanerName}
                canMove={(v) => v.status === "scheduled" && !v.pendingConsent}
                onMove={(visit, cleanerId, startMin) =>
                  setMove({ visit, cleanerId, startMin })
                }
              />
              <p className="border-t border-line px-5 py-3 text-xs text-muted">
                Siirrä keikkaa vetämällä se toisen siivoojan riville tai toiseen
                aikaan. Voit myös klikata keikkaa. Siirto vahvistetaan aina
                ennen tallennusta.
              </p>
            </Card>

            <WeekCharts
              date={date}
              isDemoToday={isDemoToday}
              weekDays={weekDays}
              visits={visits}
              cleaners={cleaners}
              absentIds={absentIds}
            />

            <SubstitutionReportCard report={report} cleanerName={cleanerName} />
          </div>

          <div className="space-y-6 xl:sticky xl:top-22">
            {notice && !plan && (
              <p
                role="status"
                className="pulse-once rounded-lg bg-primary-soft px-4 py-3 text-sm font-medium text-primary"
              >
                {notice}
              </p>
            )}
            {!plan && awaitingConsent.length + awaitingCustomer.length > 0 && (
              <Card className="border-t-4 border-t-signal">
                <CardHeader
                  title={`Odottaa vastausta (${awaitingCount})`}
                  sub="Kirjaa vastaus, kun se tulee. Kieltäytymisestä lasketaan heti uusi vaihtoehto."
                />
                <ul className="divide-y divide-line">
                  {awaitingConsent.map((v) => {
                    const c = customerById.get(v.customerId)!;
                    const sub = cleanerName(v.cleanerId);
                    const first = sub.split(" ")[0];
                    return (
                      <li key={v.id} className="space-y-2 p-5 text-sm">
                        <p>
                          <b>{first}</b>: pystyykö ottamaan sijaiskeikan?
                        </p>
                        <p className="text-muted">
                          {fmtDate(v.date)} klo {fmtTime(v.startMin)}, {c.name},{" "}
                          {c.district}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            onClick={() => respond(v.id, "consent", true)}
                            disabled={busy}
                            className={buttonClass("primary")}
                          >
                            {first} hyväksyi
                          </button>
                          <button
                            onClick={() => respond(v.id, "consent", false)}
                            disabled={busy}
                            className={buttonClass("secondary")}
                          >
                            {first} ei pysty
                          </button>
                        </div>
                      </li>
                    );
                  })}
                  {awaitingCustomer.map((v) => {
                    const c = customerById.get(v.customerId)!;
                    return (
                      <li key={v.id} className="space-y-2 p-5 text-sm">
                        <p>
                          <b>{c.name}</b> ({c.district}): sopiiko uusi aika?
                        </p>
                        <p className="text-muted">
                          {v.cleanerId
                            ? `Ehdotettu ${fmtDate(v.date)} klo ${fmtTime(v.startMin)}, ${cleanerName(v.cleanerId)}`
                            : "Vapaata aikaa ei löytynyt viikon sisällä."}
                        </p>
                        {!v.cleanerId && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              onClick={() => respond(v.id, "customer", "retry")}
                              disabled={busy}
                              className={buttonClass("primary")}
                            >
                              Etsi aika uudelleen
                            </button>
                            <button
                              onClick={() =>
                                respond(v.id, "customer", "cancel")
                              }
                              disabled={busy}
                              className={buttonClass("secondary")}
                            >
                              Peru keikka
                            </button>
                          </div>
                        )}
                        {v.cleanerId && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              onClick={() => respond(v.id, "customer", true)}
                              disabled={busy}
                              className={buttonClass("primary")}
                            >
                              Asiakas hyväksyi
                            </button>
                            <button
                              onClick={() => respond(v.id, "customer", false)}
                              disabled={busy}
                              className={buttonClass("secondary")}
                            >
                              Ei sovi, ehdota uusi aika
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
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
                <p className="text-sm text-muted">
                  Demossa viestejä ei lähetetä. Näin ne näkyisivät
                  vastaanottajalle.
                </p>
                {outbox.length === 0 ? (
                  <p className="mt-6 text-sm text-muted">
                    Ei viestejä vielä. Ne syntyvät, kun hyväksyt ehdotuksen tai
                    siirrät keikan.
                  </p>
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
                              {label}:{" "}
                              <span className="font-medium text-ink">
                                {m.recipient}
                              </span>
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

      {move && (
        <MoveDialog
          key={`${move.visit.id}-${move.cleanerId}-${move.startMin}`}
          draft={move}
          cleaners={cleaners}
          customers={customers}
          visits={visits}
          absences={absentIds.map((cleanerId) => ({ cleanerId, date }))}
          nowMin={move.visit.date === date ? DEMO_CLOCK_MIN : undefined}
          onCancel={() => setMove(null)}
          onConfirm={saveMove}
        />
      )}
      <DemoDock
        scenarioName={scenarioName}
        scenarioReported={scenarioReported}
        scenarioDone={scenarioDone}
        busy={busy}
        onSimulate={() => receiveSms(SCENARIO_CLEANER)}
        onReset={reset}
      />
    </div>
  );
}
