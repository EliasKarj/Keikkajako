import { fmtDate, fmtTime } from "@/lib/planner/time";
import type { Customer, Plan, Visit } from "@/lib/planner/types";
import { eur } from "@/lib/view";

interface Props {
  plan: Plan;
  visits: Map<string, Visit>;
  customers: Map<string, Customer>;
  cleanerName: (id: string | null) => string;
  onAccept: () => void;
  onCancel: () => void;
  busy: boolean;
}

export default function PlanPanel({ plan, visits, customers, cleanerName, onAccept, onCancel, busy }: Props) {
  const s = plan.summary;
  const absent = cleanerName(plan.absentCleanerId);

  if (s.affectedVisits === 0) {
    return (
      <section className="enter">
        <h2 className="text-2xl font-bold">{absent}: ei avoimia keikkoja</h2>
        <p className="mt-2 text-muted">Kaikki keikat on jo järjestetty, tai hänellä ei ole keikkoja tänään.</p>
        <button onClick={onCancel} className="press mt-4 border-2 border-ink px-4 py-2 font-semibold">
          Sulje
        </button>
      </section>
    );
  }

  return (
    <section className="enter" aria-labelledby="plan-title">
      <h2 id="plan-title" className="text-2xl font-bold">
        Ehdotus: {absent} sairastui
      </h2>

      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 tabular-nums">
        <div>
          <dt className="text-sm text-muted">Keikat hoidossa tänään</dt>
          <dd className="text-4xl font-bold">
            {plan.assignments.length}/{s.affectedVisits}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Liikevaihto pelastettu</dt>
          <dd className="text-4xl font-bold text-ok">{eur(s.revenueKept)}</dd>
          <dd className="text-sm text-muted">vaarassa {eur(s.revenueAtRisk)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Lisäkustannus</dt>
          <dd className="text-2xl font-bold">{eur(s.extraCostEur)}</dd>
          <dd className="text-sm text-muted">
            {s.extraKm.toFixed(1)} km, {s.extraTravelMin} min ajoa
          </dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Vaatii yhteydenoton</dt>
          <dd className="text-2xl font-bold text-signal">{s.doorConfirmations + s.reschedules}</dd>
          <dd className="text-sm text-muted">
            {s.doorConfirmations} oven varmistus, {s.reschedules} siirto
          </dd>
        </div>
      </dl>

      <ol className="mt-8 space-y-6">
        {plan.assignments.map((a, i) => {
          const v = visits.get(a.visitId)!;
          const c = customers.get(v.customerId)!;
          return (
            <li key={a.visitId} className="enter" style={{ animationDelay: `${i * 30}ms` }}>
              <div className="text-sm text-muted">
                {fmtTime(v.startMin)} · {c.district} · {c.name}
              </div>
              <div className="text-lg font-semibold">
                <span className="text-sub">{cleanerName(a.chosen.cleanerId)}</span>
                {a.chosen.delayMin > 0 ? `, alkaa ${fmtTime(a.chosen.newStartMin)}` : ", sovittuun aikaan"}
              </div>
              <ul className="mt-1 text-sm">
                {a.chosen.lines.map((l) => (
                  <li key={l.label} className="flex justify-between gap-4">
                    <span className={l.label.includes("oven") ? "font-semibold text-signal" : ""}>{l.label}</span>
                    <span className="shrink-0">{l.eur > 0 ? "+" : ""}{eur(l.eur)}</span>
                  </li>
                ))}
                <li className="flex justify-between gap-4 font-semibold">
                  <span>Yhteensä</span>
                  <span>{eur(a.chosen.totalCost)}</span>
                </li>
              </ul>
              {a.alternatives.length > 0 && (
                <p className="mt-1 text-sm text-muted">
                  Vaihtoehdot: {a.alternatives.map((x) => `${cleanerName(x.cleanerId)} ${eur(x.totalCost)}`).join(", ")}
                </p>
              )}
            </li>
          );
        })}

        {plan.reschedules.map((r) => {
          const v = visits.get(r.visitId)!;
          const c = customers.get(v.customerId)!;
          return (
            <li key={r.visitId} className="enter border-l-4 border-signal pl-4">
              <div className="text-sm text-muted">
                {fmtTime(v.startMin)} · {c.district} · {c.name}
              </div>
              <div className="text-lg font-semibold text-signal">Ei sijaista tänään</div>
              {r.proposal ? (
                <p className="font-semibold">
                  Ehdotetaan: {fmtDate(r.proposal.date)} klo {fmtTime(r.proposal.startMin)},{" "}
                  {cleanerName(r.proposal.cleanerId)}
                </p>
              ) : (
                <p className="font-semibold">Uusi aika sovitaan asiakkaan kanssa</p>
              )}
              <details className="mt-1 text-sm">
                <summary className="cursor-pointer text-muted">Miksi kukaan ei käy? ({r.reasons.length})</summary>
                <ul className="mt-1 space-y-0.5">
                  {r.reasons.map((x) => (
                    <li key={x.cleanerId}>
                      <span className="font-semibold">{cleanerName(x.cleanerId)}:</span> {x.reason}
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ol>

      <div className="mt-8 flex flex-wrap gap-3">
        <button
          onClick={onAccept}
          disabled={busy}
          className="press min-h-11 bg-ink px-5 py-3 font-semibold text-paper hover:bg-sub disabled:opacity-60"
        >
          {busy ? "Tallennetaan…" : "Hyväksy ja lähetä viestit"}
        </button>
        <button onClick={onCancel} disabled={busy} className="press min-h-11 border-2 border-ink px-5 py-3 font-semibold">
          Peru
        </button>
      </div>
      <p className="mt-2 text-sm text-muted">
        Hyväksyessä suunnitelma lasketaan uudelleen palvelimella, joten se on aina ajan tasalla.
      </p>
    </section>
  );
}
