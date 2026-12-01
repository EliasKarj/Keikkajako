import { fmtDate, fmtTime } from "@/lib/planner/time";
import type { Customer, Plan, Visit } from "@/lib/planner/types";
import { DEMO_CLOCK_MIN } from "@/lib/demo/generate";
import { eur, fmtNumber } from "@/lib/view";
import { Avatar, Card, CardHeader, buttonClass } from "./ui";

interface Props {
  plan: Plan;
  visits: Map<string, Visit>;
  customers: Map<string, Customer>;
  cleanerName: (id: string | null) => string;
  onAccept: () => void;
  onCancel: () => void;
  busy: boolean;
}

/** Planner weights are euro-equivalents, not money: shown without the € sign. */
const fmtScore = (n: number) => n.toLocaleString("fi-FI", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtHours = (min: number) => `${(min / 60).toLocaleString("fi-FI", { maximumFractionDigits: 1 })} h`;

export default function PlanPanel({ plan, visits, customers, cleanerName, onAccept, onCancel, busy }: Props) {
  const s = plan.summary;
  const absent = cleanerName(plan.absentCleanerId);
  const contacts = s.doorConfirmations + s.cleanerConsents + s.reschedules;
  const moved = plan.reschedules.filter((r) => r.proposal);
  const unresolved = plan.reschedules.length - moved.length;
  const movedValue = moved.reduce((sum, r) => sum + (visits.get(r.visitId)?.price ?? 0), 0);

  if (s.affectedVisits === 0) {
    return (
      <Card className="enter">
        <CardHeader title={`${absent}: ei avoimia keikkoja`} />
        <div className="space-y-4 p-5">
          <p className="text-sm text-muted">Kaikki keikat on jo järjestetty, tai hänellä ei ole keikkoja tänään.</p>
          <button onClick={onCancel} className={buttonClass("secondary")}>
            Sulje
          </button>
        </div>
      </Card>
    );
  }

  return (
    <Card className="enter overflow-hidden border-t-4 border-t-primary">
      <CardHeader title="Ehdotus sijaisista" sub={`${absent} on sairas, ${s.affectedVisits} keikkaa. Tilanne klo ${fmtTime(DEMO_CLOCK_MIN)}.`} />

      {/* Order follows what the supervisor has to do at 6.45: first who to contact, then the
          state of the visits. Euros are context, not the headline (they do not change the choice). */}
      <div className="space-y-3 border-b border-line p-5">
        <div className={`rounded-lg p-4 ${contacts > 0 ? "bg-signal-soft" : "bg-ok-soft"}`}>
          <div className="flex items-baseline gap-3">
            <span className={`text-4xl font-semibold ${contacts > 0 ? "text-signal" : "text-ok"}`}>{contacts}</span>
            <span className="font-semibold">{contacts === 1 ? "yhteydenotto" : "yhteydenottoa"} tarvitaan</span>
          </div>
          {contacts > 0 && (
            <ul className="mt-1 text-sm">
              {s.cleanerConsents > 0 && <li>{s.cleanerConsents} × kysy sijaiselta, pystyykö hän tulemaan</li>}
              {s.doorConfirmations > 0 && <li>{s.doorConfirmations} × oven avauksen varmistus</li>}
              {s.reschedules > 0 && <li>{s.reschedules} × uuden ajan sopiminen asiakkaan kanssa</li>}
            </ul>
          )}
        </div>
        <p className="text-sm">
          <b>{plan.assignments.length}</b> hoidossa tänään, <b>{moved.length}</b> siirtyy
          {unresolved > 0 && (
            <>
              {" "}
, <b className="text-signal">{unresolved}</b> ilman uutta aikaa
            </>
          )}
        </p>
        <p className="text-sm text-muted">
          Lisäkustannus {eur(s.extraCostEur)} ({fmtNumber(s.extraKm)} km, {s.extraTravelMin} min ajoa). Keikkojen arvo{" "}
          {eur(s.revenueKept)} tänään{movedValue > 0 ? `, ${eur(movedValue)} siirtyy` : ""}.
        </p>
      </div>

      <ol className="divide-y divide-line">
        {plan.assignments.map((a) => {
          const v = visits.get(a.visitId)!;
          const c = customers.get(v.customerId)!;
          const door = a.chosen.needsDoorConfirmation;
          const costLines = a.chosen.lines.filter((l) => l.kind === "cost");
          const weightLines = a.chosen.lines.filter((l) => l.kind === "weight");
          const cheaperExists = a.alternatives.some((x) => x.extraCostEur < a.chosen.extraCostEur);
          return (
            <li key={a.visitId} className="p-5">
              <div className="text-xs text-muted">
                {fmtTime(v.startMin)}–{fmtTime(v.startMin + v.durationMin)} {c.district}, {c.name}
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Avatar name={cleanerName(a.chosen.cleanerId)} tone="primary" />
                  <div>
                    <div className="font-semibold">{cleanerName(a.chosen.cleanerId)}</div>
                    <div className="text-sm text-muted">
                      {a.chosen.delayMin > 0
                        ? `Alkaa ${fmtTime(a.chosen.newStartMin)} (+${a.chosen.delayMin} min)`
                        : "Sovittuun aikaan"}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold">+{eur(a.chosen.extraCostEur)}</div>
                  <div className="text-xs text-muted">lisäkulu</div>
                </div>
              </div>

              {/* The money is shown straight away: what the visit is worth, what the substitute costs
                  extra and what is left. Only real costs count here, never the planner's weights. */}
              <dl className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-bg p-3 text-sm">
                <div>
                  <dt className="text-xs text-muted">Keikan arvo</dt>
                  <dd className="font-semibold">{eur(v.price)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Sijaisen lisäkulu</dt>
                  <dd className="font-semibold">−{eur(a.chosen.extraCostEur)}</dd>
                  <dd className="text-xs text-muted">
                    {fmtNumber(a.chosen.extraKm)} km, {a.chosen.extraTravelMin} min ajoa
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Jää lisäkulun jälkeen</dt>
                  <dd className="font-semibold text-ok">{eur(v.price - a.chosen.extraCostEur)}</dd>
                </div>
              </dl>
              {a.alternatives.length > 0 && (
                <p className="mt-2 text-sm text-muted">
                  Muut vaihtoehdot:{" "}
                  {a.alternatives
                    .slice(0, 3)
                    .map((x) => `${cleanerName(x.cleanerId)} +${eur(x.extraCostEur)}`)
                    .join(", ")}
                  {cheaperExists && ". Valinta ei ole halvin, koska myös aikataulu ja työpäivän pituus painavat (ks. perustelut)."}
                </p>
              )}

              {a.chosen.needsCleanerConsent && (
                <p className="mt-3 rounded-md bg-signal-soft px-3 py-2 text-sm font-medium text-signal">
                  Keikka on sijaisen sovitun päivän ulkopuolella ({fmtHours(a.chosen.dayExtensionMin)} lisää). Hänelle lähtee
                  kysymys, ja asiakkaalle kerrotaan vasta, kun hän on vahvistanut.
                </p>
              )}
              {door && (
                <p className="mt-3 rounded-md bg-signal-soft px-3 py-2 text-sm font-medium text-signal">
                  Asiakas avaa oven itse ja siivooja on yli 30 min myöhässä: varmista oven avaus.
                </p>
              )}
              <details className="group mt-3 text-sm">
                <summary className="cursor-pointer list-none text-primary">
                  <span className="group-open:hidden">Miksi {cleanerName(a.chosen.cleanerId).split(" ")[0]}?</span>
                  <span className="hidden group-open:inline">Piilota perustelut</span>
                </summary>
                <p className="mt-2 text-xs font-semibold uppercase text-muted">Oikeat kulut</p>
                <ul className="mt-1 space-y-1">
                  {costLines.map((l) => (
                    <li key={l.label} className="flex justify-between gap-4">
                      <span className="text-muted">{l.label}</span>
                      <span className="shrink-0">{eur(l.eur)}</span>
                    </li>
                  ))}
                  <li className="flex justify-between gap-4 border-t border-line pt-1 font-semibold">
                    <span>Lisäkulu yhteensä</span>
                    <span>{eur(a.chosen.extraCostEur)}</span>
                  </li>
                </ul>
                {weightLines.length > 0 && (
                  <>
                    <p className="mt-3 text-xs font-semibold uppercase text-muted">Painotukset valinnassa (eivät ole kuluja)</p>
                    <ul className="mt-1 space-y-1">
                      {weightLines.map((l) => (
                        <li key={l.label} className="flex justify-between gap-4">
                          <span className="text-muted">
                            {l.label.replace(" → varmista oven avaus asiakkaalta", "").replace(" → kysy siivoojalta", "")}
                          </span>
                          <span className="shrink-0">
                            {l.eur > 0 ? "+" : ""}
                            {fmtScore(l.eur)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <p className="mt-3 flex justify-between gap-4 border-t border-line pt-1">
                  <span className="font-semibold">Vertailuarvo</span>
                  <span className="font-semibold">{fmtScore(a.chosen.totalCost)}</span>
                </p>
                <p className="mt-1 text-xs text-muted">
                  Vertailuarvo = kulut + painotukset. Pienin arvo valitaan.
                  {a.alternatives.length > 0 &&
                    ` Muiden arvot: ${a.alternatives
                      .slice(0, 3)
                      .map((x) => `${cleanerName(x.cleanerId)} ${fmtScore(x.totalCost)}`)
                      .join(", ")}.`}
                </p>
              </details>
            </li>
          );
        })}

        {plan.reschedules.map((r) => {
          const v = visits.get(r.visitId)!;
          const c = customers.get(v.customerId)!;
          return (
            <li key={r.visitId} className="p-5">
              <div className="text-xs text-muted">
                {fmtTime(v.startMin)}–{fmtTime(v.startMin + v.durationMin)} {c.district}, {c.name}
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <div className="font-semibold text-signal">Ei sijaista tänään</div>
                <div className="text-right">
                  <div className="text-sm font-semibold">{eur(v.price)}</div>
                  <div className="text-xs text-muted">{r.proposal ? "siirtyy" : "vaarassa"}</div>
                </div>
              </div>
              <p className="text-sm">
                {r.proposal ? (
                  <>
                    Ehdotetaan <b>{fmtDate(r.proposal.date)} klo {fmtTime(r.proposal.startMin)}</b>, {cleanerName(r.proposal.cleanerId)}
                  </>
                ) : (
                  "Uusi aika sovitaan asiakkaan kanssa"
                )}
              </p>
              <details className="group mt-3 text-sm">
                <summary className="cursor-pointer list-none text-primary">
                  <span className="group-open:hidden">Miksi kukaan ei käy?</span>
                  <span className="hidden group-open:inline">Piilota syyt</span>
                </summary>
                <ul className="mt-2 space-y-1">
                  {r.reasons.map((x) => (
                    <li key={x.cleanerId}>
                      <span className="font-medium">{cleanerName(x.cleanerId)}:</span> <span className="text-muted">{x.reason}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ol>

      <div className="space-y-2 border-t border-line p-5">
        <div className="flex gap-2">
          <button onClick={onAccept} disabled={busy} className={`${buttonClass("primary", "lg")} flex-1`}>
            {busy ? "Tallennetaan…" : "Hyväksy ja lähetä viestit"}
          </button>
          <button onClick={onCancel} disabled={busy} className={buttonClass("secondary", "lg")}>
            Peru
          </button>
        </div>
        <p className="text-xs text-muted">Hyväksyessä suunnitelma lasketaan uudelleen palvelimella, joten se on aina ajan tasalla.</p>
      </div>
    </Card>
  );
}
