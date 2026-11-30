"use client";

import { useState } from "react";
import { fmtTime } from "@/lib/planner/time";
import { DEMO_CLOCK_MIN } from "@/lib/demo/generate";
import { buttonClass } from "./ui";

interface Props {
  scenarioName: string;
  scenarioReported: boolean;
  scenarioDone: boolean;
  busy: boolean;
  onSimulate: () => void;
  onReset: () => void;
}

/**
 * Demo controls, kept out of the supervisor's normal view: a small tab at the bottom of the screen
 * that opens a panel. Closed by default, so the supervisor's view looks like the real tool.
 */
export default function DemoDock({ scenarioName, scenarioReported, scenarioDone, busy, onSimulate, onReset }: Props) {
  const [open, setOpen] = useState(false);

  const first = scenarioName.split(" ")[0];
  const clock = fmtTime(DEMO_CLOCK_MIN);

  return (
    <div className="fixed right-4 bottom-4 z-30 flex flex-col items-end gap-2">
      {open && (
        <section
          id="demo-dock"
          aria-label="Demon ohjaus"
          className="dock-open w-[min(380px,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-5 shadow-[0_8px_30px_rgba(23,33,30,0.12)]"
        >
          <h2 className="text-base font-semibold">Kokeile demoa</h2>
          <ol className="mt-3 space-y-4 text-sm">
            <li>
              <p className="font-medium">1. Normaali päivä</p>
              <p className="text-muted">Aloita ja kuittaa keikkoja Sannan puhelimessa. Taulu päivittyy heti.</p>
              <a href="/siivooja" target="_blank" rel="noopener" className={`${buttonClass("secondary")} mt-2`}>
                Avaa Sannan puhelinnäkymä ↗
              </a>
            </li>
            <li>
              <p className="font-medium">2. Poikkeus: siivooja sairastuu</p>
              <p className="text-muted">
                {scenarioDone
                  ? `${first}n keikat on järjestetty. Vastaukset ja viestit näkyvät oikealla.`
                  : scenarioReported
                    ? `${scenarioName} on sairas. Ilmoitus näkyy taulun yläpuolella.`
                    : `Klo ${clock} ${scenarioName} ilmoittaa tekstiviestillä olevansa sairas (rajapinta POST /api/absences). Sijaiset lasketaan tilanteesta klo ${clock}.`}
              </p>
              {!scenarioReported && (
                <button onClick={onSimulate} disabled={busy} className={`${buttonClass("primary")} mt-2`}>
                  {busy ? "Lasketaan…" : `Simuloi ${first}n sairastumisilmoitus`}
                </button>
              )}
            </li>
            <li>
              <p className="font-medium">3. Alusta</p>
              <button onClick={onReset} disabled={busy} className={`${buttonClass("secondary")} mt-2`}>
                Nollaa demo
              </button>
            </li>
          </ol>
        </section>
      )}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="demo-dock"
        className={`${buttonClass(open ? "secondary" : "dark")} shadow-[0_4px_14px_rgba(23,33,30,0.18)]`}
      >
        {open ? "Pienennä demon ohjaus" : "Demon ohjaus"}
      </button>
    </div>
  );
}
