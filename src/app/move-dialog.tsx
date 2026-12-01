"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { checkMove } from "@/lib/planner/move";
import { fmtDate, fmtTime } from "@/lib/planner/time";
import type { Cleaner, Customer } from "@/lib/planner/types";
import type { VisitView } from "@/lib/view";
import { buttonClass } from "./ui";

/** Start times offered in the dialog: 7.00–19.00 every 15 minutes */
const TIMES = Array.from(
  { length: (19 - 7) * 4 + 1 },
  (_, i) => 7 * 60 + i * 15,
);

const CHANNEL_LABEL = {
  sms: "Tekstiviesti",
  email: "Sähköposti",
  internal: "Siivoojalle",
} as const;

export interface MoveDraft {
  visit: VisitView;
  cleanerId: string;
  startMin: number;
}

/**
 * Confirmation for a manual move. Opens after a drag (pre-filled with the drop target) or a click
 * (pre-filled with the current place). The supervisor can still adjust the cleaner and the time.
 * The checks are recomputed on every change with the same function the server uses.
 */
export default function MoveDialog({
  draft,
  cleaners,
  customers,
  visits,
  absences,
  nowMin,
  onCancel,
  onConfirm,
}: {
  draft: MoveDraft;
  cleaners: Cleaner[];
  customers: Customer[];
  visits: VisitView[];
  absences: { cleanerId: string; date: string }[];
  nowMin?: number;
  onCancel: () => void;
  /** Resolves to an error message, or null when the move was saved */
  onConfirm: (cleanerId: string, startMin: number, cleanerAgreed: boolean) => Promise<string | null>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [cleanerId, setCleanerId] = useState(draft.cleanerId);
  const [startMin, setStartMin] = useState(draft.startMin);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The tick is for one situation only: if the cleaner or time changes, it has to be given again
  const [agreedFor, setAgreedFor] = useState<string | null>(null);
  const { visit } = draft;
  const customer = customers.find((c) => c.id === visit.customerId)!;
  const name = (id: string | null) =>
    cleaners.find((c) => c.id === id)?.name ?? "ei siivoojaa";

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const check = useMemo(
    () =>
      checkMove({
        visit,
        toCleanerId: cleanerId,
        toStartMin: startMin,
        cleaners,
        customers,
        visits,
        absences,
        nowMin,
      }),
    [visit, cleanerId, startMin, cleaners, customers, visits, absences, nowMin],
  );
  const agreed = check.agreementNeeded !== null && agreedFor === check.agreementNeeded;
  const canSave = check.changed && check.blockers.length === 0 && (check.agreementNeeded === null || agreed);
  const times = TIMES.includes(visit.startMin)
    ? TIMES
    : [...TIMES, visit.startMin].sort((a, b) => a - b);
  const span = (s: number) => `${fmtTime(s)}–${fmtTime(s + visit.durationMin)}`;

  async function confirm() {
    setBusy(true);
    setError(null);
    const err = await onConfirm(cleanerId, startMin, agreed);
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      aria-labelledby="move-title"
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/40"
    >
      <div className="border-b border-line px-6 py-5">
        <h2 id="move-title" className="text-lg font-semibold">
          Siirretäänkö keikka?
        </h2>
        <p className="mt-1 text-sm text-muted">
          {customer.name}, {customer.district}, {fmtDate(visit.date)}, kesto{" "}
          {visit.durationMin} min
        </p>
      </div>

      <div className="space-y-5 px-6 py-5">
        <dl className="grid grid-cols-[4.5rem_1fr] items-center gap-x-3 gap-y-3 text-sm">
          <dt className="text-muted">Nyt</dt>
          <dd>
            {name(visit.cleanerId)}, klo {span(visit.startMin)}
          </dd>
          <dt className="text-muted">Uusi</dt>
          <dd className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="move-cleaner">
              Siivooja
            </label>
            <select
              id="move-cleaner"
              value={cleanerId}
              onChange={(e) => setCleanerId(e.target.value)}
              className="min-h-10 rounded-lg border border-line bg-surface px-2.5"
            >
              {cleaners.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor="move-time">
              Alkamisaika
            </label>
            <select
              id="move-time"
              value={startMin}
              onChange={(e) => setStartMin(Number(e.target.value))}
              className="min-h-10 rounded-lg border border-line bg-surface px-2.5"
            >
              {times.map((t) => (
                <option key={t} value={t}>
                  klo {span(t)}
                </option>
              ))}
            </select>
          </dd>
        </dl>

        <div aria-live="polite" className="space-y-3 text-sm">
          {!check.changed && (
            <p className="text-muted">Valitse uusi siivooja tai aika.</p>
          )}
          {check.blockers.length > 0 && (
            <div className="rounded-lg bg-signal-soft px-4 py-3">
              <p className="font-semibold text-signal">Siirto ei onnistu</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {check.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          )}
          {check.blockers.length === 0 && check.warnings.length > 0 && (
            <div className="rounded-lg border border-signal/40 px-4 py-3">
              <p className="font-semibold">Huomioi ennen siirtoa</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {check.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          {check.changed && check.blockers.length === 0 && check.agreementNeeded && (
            <div className="rounded-lg bg-signal-soft px-4 py-3">
              <p className="font-semibold text-signal">Sovi siirrosta siivoojan kanssa</p>
              <p className="mt-1">{check.agreementNeeded}. Viestit lähtevät vasta, kun vahvistat.</p>
              <label className="mt-2 flex min-h-10 cursor-pointer items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreedFor(e.target.checked ? check.agreementNeeded : null)}
                  className="h-5 w-5 accent-[var(--primary)]"
                />
                Olen sopinut tästä siivoojan kanssa
              </label>
            </div>
          )}
          {check.changed &&
            check.blockers.length === 0 &&
            check.warnings.length === 0 &&
            !check.agreementNeeded && (
              <p className="rounded-lg bg-primary-soft px-4 py-3 font-medium text-primary">
                Sopii aikatauluun: ei päällekkäisyyksiä, ajoajat riittävät.
              </p>
            )}
          {check.changed &&
            check.blockers.length === 0 &&
            check.messages.length > 0 && (
              <details>
                <summary className="cursor-pointer text-muted">
                  Siirto lähettää {check.messages.length}{" "}
                  {check.messages.length === 1 ? "viestin" : "viestiä"}
                </summary>
                <ul className="mt-2 space-y-2">
                  {check.messages.map((m, i) => (
                    <li
                      key={i}
                      className="rounded-lg border border-line px-3 py-2"
                    >
                      <span className="text-xs text-muted">
                        {CHANNEL_LABEL[m.channel]}: {m.recipient}
                      </span>
                      <p className="mt-0.5">{m.body}</p>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          {error && (
            <p role="alert" className="font-medium text-signal">
              {error}
            </p>
          )}
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-line px-6 py-4">
        <button
          type="button"
          className={buttonClass("secondary")}
          onClick={onCancel}
          disabled={busy}
        >
          Peruuta
        </button>
        <button
          type="button"
          className={buttonClass("primary")}
          onClick={confirm}
          disabled={busy || !canSave}
        >
          {busy
            ? "Siirretään…"
            : check.warnings.length
              ? "Siirrä silti"
              : "Siirrä keikka"}
        </button>
      </div>
    </dialog>
  );
}
