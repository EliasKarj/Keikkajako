"use client";

import { costShare, reportCsv, type SubstitutionReport } from "@/lib/report";
import { eur, fmtNumber } from "@/lib/view";
import { Card, CardHeader, buttonClass } from "./ui";

const dayMonth = (date: string) => {
  const [, m, d] = date.split("-").map(Number);
  return `${d}.${m}.`;
};

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg bg-bg p-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

/**
 * Weekly report for the supervisor: what the sick calls cost and what was saved.
 * Figures come from the accepted plans in the audit log (see lib/report.ts).
 */
export default function SubstitutionReportCard({
  report,
  cleanerName,
}: {
  report: SubstitutionReport;
  cleanerName: (id: string) => string;
}) {
  const r = report;
  const share = costShare(r);

  function download() {
    // The BOM makes Excel read the file as UTF-8 (ä, ö)
    const blob = new Blob(["﻿" + reportCsv(r, cleanerName)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sijaisraportti-vk${r.week}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Card>
      <CardHeader
        title={`Sijaisjärjestelyt, viikko ${r.week}`}
        sub={`${dayMonth(r.weekStart)}–${dayMonth(r.weekEnd)} · hyväksytyt ehdotukset`}
      >
        {r.sickCalls > 0 && (
          <button onClick={download} className={buttonClass("secondary")}>
            Lataa CSV
          </button>
        )}
      </CardHeader>

      {r.sickCalls === 0 ? (
        <p className="p-5 text-sm text-muted">
          Ei sairastumisia tällä viikolla. Luvut syntyvät, kun hyväksyt sijaisehdotuksen.
        </p>
      ) : (
        <div className="space-y-3 p-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Sairastumisia" value={String(r.sickCalls)} sub={`${r.affectedVisits} keikkaa koski`} />
            <Stat
              label="Hoidettu samana päivänä"
              value={`${r.coveredSameDay}/${r.affectedVisits}`}
              sub={`${r.rescheduled} siirtyi toiseen päivään`}
            />
            <Stat label="Liikevaihto säilyi" value={eur(r.revenueKept)} sub={`vaarassa oli ${eur(r.revenueAtRisk)}`} />
            <Stat
              label="Sijaisten lisäkulu"
              value={eur(r.extraCostEur)}
              sub={`${share === null ? "–" : `${fmtNumber(share * 100)} %`} säilyneestä · ${fmtNumber(r.extraKm)} km`}
            />
          </div>
          <p className="text-sm text-muted">
            Yhteydenotot: {r.cleanerConsents} sijaisen suostumusta, {r.doorConfirmations} oven avauksen varmistusta.
            Jälkikäteen: {r.consentsDeclined} sijaista kieltäytyi, {r.reschedulesAccepted} asiakasta hyväksyi uuden ajan,{" "}
            {r.cancelled} keikkaa peruttiin, {r.manualMoves} siirtoa käsin.
          </p>
          <p className="text-xs text-muted">
            Lisäkulu on km-korvaus ja ajoaika. Eurot ovat hyväksyntähetken ehdotuksen mukaisia.
          </p>
        </div>
      )}
    </Card>
  );
}
