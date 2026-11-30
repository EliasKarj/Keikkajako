"use client";

import { useState } from "react";
import { fmtDate, isoWeekday } from "@/lib/planner/time";
import type { Cleaner } from "@/lib/planner/types";
import type { VisitView } from "@/lib/view";
import { Card, CardHeader } from "./ui";

/*
  Two small charts under the board.
  - Week load: booked hours per working day against the working hours available. Live data:
    reassignments, reschedules and cancellations move the bars.
  - Sick calls per week: earlier weeks are example data (the demo has no history); the current
    week counts today's real absences, so it moves when someone calls in sick.
  Colours: one hue (the product green). Past weeks use a lighter step of the same hue that still
  has 3:1 contrast on white (#5e9c8c, 3.18:1); the current week is the full green.
*/

const GREEN = "#1d6a58";
const GREEN_LIGHT = "#5e9c8c";
const GRID = "#e3e6ea";
const INK_MUTED = "#55625d";

/** Example history for the sick-call chart: previous seven weeks, oldest first. */
const EXAMPLE_SICK_CALLS = [2, 3, 1, 4, 2, 3, 2];

function isoWeek(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  const day = isoWeekday(date);
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

const niceMax = (v: number, step: number) =>
  Math.max(step, Math.ceil(v / step) * step);

/** Column with a 4px rounded top, square at the baseline. */
function columnPath(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, h, w / 2);
  if (h <= 0) return "";
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

interface Datum {
  label: string;
  value: number;
  /** Optional reference value drawn as a tick (capacity) */
  ref?: number;
  emphasis?: boolean;
  tooltip: string;
}

function ColumnChart({
  data,
  max,
  ticks,
  unit,
  ariaLabel,
}: {
  data: Datum[];
  max: number;
  ticks: number[];
  unit: string;
  ariaLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 460;
  const H = 180;
  const left = 34;
  const bottom = 24;
  const top = 8;
  const plotW = W - left - 8;
  const plotH = H - bottom - top;
  const slot = plotW / data.length;
  const barW = Math.min(24, slot * 0.5);
  const y = (v: number) => top + plotH - (v / max) * plotH;

  return (
    <div>
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="img"
          aria-label={ariaLabel}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={left}
                x2={W - 8}
                y1={y(t)}
                y2={y(t)}
                stroke={GRID}
                strokeWidth={1}
              />
              <text
                x={left - 6}
                y={y(t) + 4}
                textAnchor="end"
                fontSize={11}
                fill={INK_MUTED}
              >
                {t}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = left + slot * i + slot / 2;
            const h = (d.value / max) * plotH;
            return (
              <g key={d.label}>
                <path
                  d={columnPath(cx - barW / 2, y(d.value), barW, h)}
                  fill={d.emphasis ? GREEN : GREEN_LIGHT}
                  opacity={hover === null || hover === i ? 1 : 0.55}
                />
                {d.ref !== undefined && (
                  <line
                    x1={cx - barW / 2 - 6}
                    x2={cx + barW / 2 + 6}
                    y1={y(d.ref)}
                    y2={y(d.ref)}
                    stroke={INK_MUTED}
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                )}
                <text
                  x={cx}
                  y={H - 6}
                  textAnchor="middle"
                  fontSize={11}
                  fill={INK_MUTED}
                  fontWeight={d.emphasis ? 600 : 400}
                >
                  {d.label}
                </text>
                {/* Hit target: the whole slot, bigger than the mark */}
                <rect
                  x={left + slot * i}
                  y={top}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
              </g>
            );
          })}
        </svg>
        {hover !== null && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md bg-ink px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-sm"
            style={{
              left: `${Math.min(80, Math.max(20, ((left + slot * hover + slot / 2) / W) * 100))}%`,
              top: `calc(${(y(Math.max(data[hover].value, data[hover].ref ?? 0)) / H) * 100}% - 6px)`,
            }}
          >
            {data[hover].tooltip}
          </div>
        )}
      </div>
      <details className="mt-1 text-xs text-muted">
        <summary className="cursor-pointer">Näytä taulukkona</summary>
        <table className="mt-2 w-full text-left">
          <tbody>
            {data.map((d) => (
              <tr key={d.label} className="border-t border-line">
                <th className="py-1 font-normal">{d.label}</th>
                <td className="py-1 text-right text-ink">
                  {d.value.toLocaleString("fi-FI")} {unit}
                  {d.ref !== undefined &&
                    ` / ${d.ref.toLocaleString("fi-FI")} ${unit}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export default function WeekCharts({
  date,
  weekDays,
  visits,
  cleaners,
  absentIds,
}: {
  date: string;
  weekDays: string[];
  visits: VisitView[];
  cleaners: Cleaner[];
  absentIds: string[];
}) {
  // Load: booked hours (anything with a cleaner, incl. proposals offered to customers)
  const load: Datum[] = weekDays.map((d) => {
    const booked =
      visits
        .filter((v) => v.date === d && v.cleanerId)
        .reduce((s, v) => s + v.durationMin, 0) / 60;
    const working = cleaners.filter(
      (c) =>
        c.workDays.includes(isoWeekday(d)) &&
        !(d === date && absentIds.includes(c.id)),
    );
    const capacity =
      working.reduce((s, c) => s + (c.shiftEndMin - c.shiftStartMin), 0) / 60;
    const pct = capacity ? Math.round((booked / capacity) * 100) : 0;
    const label = d === date ? "Tänään" : fmtDate(d).split(" ")[0];
    return {
      label,
      value: Math.round(booked * 10) / 10,
      ref: capacity,
      emphasis: d === date,
      tooltip: `${d === date ? "Tänään" : fmtDate(d)}: ${booked.toLocaleString("fi-FI", { maximumFractionDigits: 1 })} h varattu / ${capacity} h työaikaa (${pct} %)`,
    };
  });
  const loadMax = niceMax(
    Math.max(...load.map((d) => Math.max(d.value, d.ref ?? 0))),
    20,
  );

  // Sick calls: example history + this week live
  const week = isoWeek(date);
  const sick: Datum[] = [
    ...EXAMPLE_SICK_CALLS.map((n, i) => ({
      label: `vk ${week - EXAMPLE_SICK_CALLS.length + i}`,
      value: n,
      tooltip: `Viikko ${week - EXAMPLE_SICK_CALLS.length + i}: ${n} sairastumista (esimerkkidataa)`,
    })),
    {
      label: `vk ${week}`,
      value: absentIds.length,
      emphasis: true,
      tooltip: `Tämä viikko: ${absentIds.length} sairastumista tähän mennessä`,
    },
  ];
  const sickMax = niceMax(Math.max(...sick.map((d) => d.value)), 2);

  return (
    <Card>
      <CardHeader title="Viikon tilanne" />
      <div className="grid gap-8 p-5 md:grid-cols-2">
        <section aria-labelledby="load-title">
          <h3 id="load-title" className="text-sm font-semibold">
            Kuormitus: varatut tunnit
          </h3>
          <p className="mb-2 flex items-center gap-2 text-xs text-muted">
            <span
              className="inline-block h-0.5 w-4 rounded-full"
              style={{ background: INK_MUTED }}
            />
            käytettävissä oleva työaika
          </p>
          <ColumnChart
            data={load}
            max={loadMax}
            ticks={[0, loadMax / 2, loadMax]}
            unit="h"
            ariaLabel={`Varatut tunnit päivittäin: ${load.map((d) => `${d.label} ${d.value} / ${d.ref} h`).join(", ")}`}
          />
        </section>
        <section aria-labelledby="sick-title">
          <h3 id="sick-title" className="text-sm font-semibold">
            Sairastumiset viikoittain
          </h3>
          <p className="mb-2 text-xs text-muted">
            Aiemmat viikot ovat esimerkkidataa. Tämä viikko päivittyy
            ilmoitusten mukaan.
          </p>
          <ColumnChart
            data={sick}
            max={sickMax}
            ticks={[0, sickMax / 2, sickMax]}
            unit="kpl"
            ariaLabel={`Sairastumiset viikoittain: ${sick.map((d) => `${d.label} ${d.value}`).join(", ")}`}
          />
        </section>
      </div>
    </Card>
  );
}
