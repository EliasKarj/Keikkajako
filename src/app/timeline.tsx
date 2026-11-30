"use client";

import { useRef, useState } from "react";
import { fmtTime } from "@/lib/planner/time";
import type { Cleaner, Customer } from "@/lib/planner/types";
import type { VisitView } from "@/lib/view";
import { Avatar } from "./ui";

const DAY_START = 8 * 60;
const DAY_END = 17 * 60;
const HOURS = Array.from(
  { length: (DAY_END - DAY_START) / 60 + 1 },
  (_, i) => 8 + i,
);
const pct = (min: number) => ((min - DAY_START) / (DAY_END - DAY_START)) * 100;

interface Props {
  date: string;
  cleaners: Cleaner[];
  customers: Map<string, Customer>;
  visits: VisitView[];
  absentIds: string[];
  cleanerName: (id: string | null) => string;
  /** Progress ("2/3 tehty") only makes sense for today */
  isToday: boolean;
  /** Which visits the supervisor may drag (or click) to move */
  canMove?: (v: VisitView) => boolean;
  /** Called on drop, and on click / Enter with the visit's current place */
  onMove?: (v: VisitView, toCleanerId: string, toStartMin: number) => void;
}

const SNAP = 15;
/** Pointer must travel this far before a press becomes a drag (so a click stays a click) */
const DRAG_THRESHOLD_PX = 5;

interface Drag {
  visit: VisitView;
  /** Where in the block the pointer grabbed it, in minutes from its start */
  grabMin: number;
  startX: number;
  startY: number;
  active: boolean;
  target: { cleanerId: string; startMin: number } | null;
}

/** One row per cleaner, visits as blocks on an 8–17 axis. */
export default function Timeline({
  date,
  cleaners,
  customers,
  visits,
  absentIds,
  cleanerName,
  isToday,
  canMove = () => false,
  onMove,
}: Props) {
  // Reschedule proposals are shown on the day they were offered for (dashed, waiting for an answer)
  const today = visits.filter((v) => v.date === date && v.cleanerId);
  const tracks = useRef(new Map<string, HTMLDivElement>());
  const [drag, setDrag] = useState<Drag | null>(null);
  const suppressClick = useRef(false);

  /** Pointer position -> cleaner row and start time, snapped to 15 minutes and kept on the board */
  function targetAt(x: number, y: number, d: Drag) {
    for (const [cleanerId, el] of tracks.current) {
      const r = el.getBoundingClientRect();
      if (y < r.top || y > r.bottom) continue;
      const atPointer =
        DAY_START +
        ((x - r.left) / r.width) * (DAY_END - DAY_START) -
        d.grabMin;
      const snapped = Math.round(atPointer / SNAP) * SNAP;
      const startMin = Math.min(
        Math.max(snapped, DAY_START),
        DAY_END - Math.min(d.visit.durationMin, DAY_END - DAY_START),
      );
      return { cleanerId, startMin };
    }
    return null;
  }

  function onPointerDown(
    e: React.PointerEvent<HTMLElement>,
    v: VisitView,
  ) {
    if (e.button !== 0) return;
    const track = tracks.current.get(v.cleanerId!);
    if (!track) return;
    const r = track.getBoundingClientRect();
    const minAtPointer =
      DAY_START + ((e.clientX - r.left) / r.width) * (DAY_END - DAY_START);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({
      visit: v,
      grabMin: minAtPointer - v.startMin,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      target: null,
    });
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!drag) return;
    const moved =
      Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) >
      DRAG_THRESHOLD_PX;
    if (!drag.active && !moved) return;
    setDrag({
      ...drag,
      active: true,
      target: targetAt(e.clientX, e.clientY, drag),
    });
  }

  function onPointerUp() {
    if (!drag) return;
    if (drag.active) {
      // The click that follows a drag must not open the dialog a second time
      suppressClick.current = true;
      if (drag.target)
        onMove?.(drag.visit, drag.target.cleanerId, drag.target.startMin);
    }
    setDrag(null);
  }

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[820px] pb-2">
        <div className="grid grid-cols-[13rem_1fr] border-b border-line text-xs text-muted">
          <div className="px-5 py-2">Siivooja</div>
          <div className="relative mr-5 h-8">
            {HOURS.map((h) => (
              <span
                key={h}
                className={`absolute top-2 ${h === 8 ? "" : h === 17 ? "-translate-x-full" : "-translate-x-1/2"}`}
                style={{ left: `${pct(h * 60)}%` }}
              >
                {h}.00
              </span>
            ))}
          </div>
        </div>

        {cleaners.map((c) => {
          const absent = absentIds.includes(c.id);
          const own = today.filter((v) => v.cleanerId === c.id);
          const booked = own.filter((v) => v.status !== "needs_reschedule");
          const load = booked.reduce((s, v) => s + v.durationMin, 0);
          return (
            <div
              key={c.id}
              className={`grid grid-cols-[13rem_1fr] border-b border-line last:border-b-0 ${absent ? "bg-signal-soft" : ""}`}
            >
              <div className="flex items-center gap-3 px-5 py-3">
                <Avatar name={c.name} tone={absent ? "signal" : "neutral"} />
                <div className="min-w-0">
                  <div
                    className={`truncate text-sm font-semibold ${absent ? "text-signal" : ""}`}
                  >
                    {c.name}
                  </div>
                  <div className="text-xs text-muted">
                    {absent
                      ? "Sairaana"
                      : own.length === 0
                        ? "Ei keikkoja"
                        : isToday
                          ? `${booked.filter((v) => v.status === "done").length}/${booked.length} tehty, ${(load / 60).toLocaleString("fi-FI")} h`
                          : `${booked.length} ${booked.length === 1 ? "keikka" : "keikkaa"}, ${(load / 60).toLocaleString("fi-FI")} h`}
                  </div>
                </div>
              </div>
              <div
                ref={(el) => {
                  if (el) tracks.current.set(c.id, el);
                  else tracks.current.delete(c.id);
                }}
                className={`relative mr-5 h-16 ${drag?.active && drag.target?.cleanerId === c.id ? "bg-primary-soft/60" : ""}`}
              >
                {HOURS.map((h) => (
                  <div
                    key={h}
                    aria-hidden
                    className="absolute inset-y-0 border-l border-line"
                    style={{ left: `${pct(h * 60)}%` }}
                  />
                ))}
                {own.map((v) => {
                  const cust = customers.get(v.customerId);
                  const substitute =
                    v.originalCleanerId !== null &&
                    v.originalCleanerId !== v.cleanerId;
                  // Progress wins over "substitute": what is happening now matters most
                  const orphan = absent && v.status === "scheduled";
                  const proposal = v.status === "needs_reschedule";
                  const style = orphan
                    ? "stripe border-signal text-ink"
                    : proposal
                      ? "border-dashed border-signal bg-surface text-ink"
                      : v.pendingConsent
                        ? "border-dashed border-primary bg-primary-soft text-ink"
                        : v.status === "done"
                          ? "border-line bg-bg text-muted"
                          : v.status === "in_progress"
                            ? "border-2 border-primary bg-primary-soft text-ink"
                            : substitute
                              ? "border-primary bg-primary text-white"
                              : "border-line bg-surface text-ink";
                  const movable = !!onMove && canMove(v);
                  const onPrimary =
                    substitute &&
                    v.status === "scheduled" &&
                    !orphan &&
                    !v.pendingConsent;
                  return (
                    <Block
                      key={v.id}
                      movable={movable}
                      className={`enter absolute top-2 bottom-2 overflow-hidden rounded-md border px-2 py-1 text-left text-xs leading-tight ${style} ${
                        movable
                          ? "cursor-grab touch-none hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:cursor-grabbing"
                          : ""
                      } ${drag?.active && drag.visit.id === v.id ? "opacity-40" : ""}`}
                      style={{
                        left: `calc(${pct(v.startMin)}% + 2px)`,
                        width: `calc(${pct(v.startMin + v.durationMin) - pct(v.startMin)}% - 4px)`,
                      }}
                      title={`${fmtTime(v.startMin)}–${fmtTime(v.startMin + v.durationMin)} ${cust?.name}, ${cust?.district}${movable ? ". Siirrä vetämällä tai klikkaa." : ""}`}
                      aria-label={
                        movable
                          ? `Siirrä keikka: ${cust?.name}, klo ${fmtTime(v.startMin)}, ${c.name}`
                          : undefined
                      }
                      onPointerDown={
                        movable ? (e) => onPointerDown(e, v) : undefined
                      }
                      onPointerMove={movable ? onPointerMove : undefined}
                      onPointerUp={movable ? onPointerUp : undefined}
                      onPointerCancel={
                        movable ? () => setDrag(null) : undefined
                      }
                      onClick={
                        movable
                          ? () => {
                              if (suppressClick.current) {
                                suppressClick.current = false;
                                return;
                              }
                              onMove?.(v, v.cleanerId!, v.startMin);
                            }
                          : undefined
                      }
                    >
                      <div className="flex items-center gap-1 truncate font-semibold">
                        <span>{fmtTime(v.startMin)}</span>
                        <span className="truncate">{cust?.district}</span>
                      </div>
                      <div
                        className={`truncate ${onPrimary ? "text-white" : v.status === "in_progress" ? "font-medium text-primary" : "text-muted"}`}
                      >
                        {proposal
                          ? "siirtoehdotus"
                          : v.pendingConsent
                            ? `kysytty ${cleanerName(v.cleanerId).split(" ")[0]}lta`
                            : v.status === "done"
                              ? `Valmis ${v.completedAt}`
                              : v.status === "in_progress"
                                ? `Käynnissä ${v.startedAt} alkaen`
                                : substitute
                                  ? `tuuraa ${cleanerName(v.originalCleanerId)}`
                                  : cust?.name}
                      </div>
                      {v.needsDoorConfirmation && v.status === "scheduled" && (
                        <span className="absolute top-1 right-1 rounded bg-signal px-1 text-[10px] font-semibold text-white">
                          ovi?
                        </span>
                      )}
                    </Block>
                  );
                })}
                {drag?.active && drag.target?.cleanerId === c.id && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute top-2 bottom-2 z-10 rounded-md border-2 border-dashed border-primary bg-surface/80 px-2 py-1 text-xs font-semibold text-primary"
                    style={{
                      left: `calc(${pct(drag.target.startMin)}% + 2px)`,
                      width: `calc(${pct(drag.target.startMin + drag.visit.durationMin) - pct(drag.target.startMin)}% - 4px)`,
                    }}
                  >
                    {fmtTime(drag.target.startMin)}–
                    {fmtTime(drag.target.startMin + drag.visit.durationMin)}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A visit block: a button when it can be moved (focusable, Enter opens the move dialog), else a plain box. */
function Block({
  movable,
  children,
  ...rest
}: { movable: boolean } & React.HTMLAttributes<HTMLElement>) {
  return movable ? (
    <button
      type="button"
      {...(rest as React.ButtonHTMLAttributes<HTMLButtonElement>)}
    >
      {children}
    </button>
  ) : (
    <div {...rest}>{children}</div>
  );
}
