import { fmtTime } from "@/lib/planner/time";
import type { Cleaner, Customer } from "@/lib/planner/types";
import type { VisitView } from "@/lib/view";

const DAY_START = 8 * 60;
const DAY_END = 17 * 60;
const HOURS = Array.from({ length: (DAY_END - DAY_START) / 60 + 1 }, (_, i) => 8 + i);
const pct = (min: number) => ((min - DAY_START) / (DAY_END - DAY_START)) * 100;

interface Props {
  date: string;
  cleaners: Cleaner[];
  customers: Map<string, Customer>;
  visits: VisitView[];
  absentIds: string[];
  cleanerName: (id: string | null) => string;
}

/** One row per cleaner, visits as blocks on an 8–17 axis. */
export default function Timeline({ date, cleaners, customers, visits, absentIds, cleanerName }: Props) {
  const today = visits.filter((v) => v.date === date && v.status !== "needs_reschedule");

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="grid grid-cols-[9rem_1fr] text-sm text-muted">
          <div />
          <div className="relative h-6">
            {HOURS.map((h) => (
              <span key={h} className="absolute -translate-x-1/2" style={{ left: `${pct(h * 60)}%` }}>
                {h}
              </span>
            ))}
          </div>
        </div>

        {cleaners.map((c) => {
          const absent = absentIds.includes(c.id);
          const own = today.filter((v) => v.cleanerId === c.id);
          return (
            <div key={c.id} className="grid grid-cols-[9rem_1fr] items-stretch border-t border-line">
              <div className="py-3 pr-3">
                <div className={`font-semibold ${absent ? "text-signal line-through" : ""}`}>{c.name}</div>
                {absent && <div className="text-sm text-signal">sairas</div>}
              </div>
              <div className="relative h-[4.5rem]">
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
                  const substitute = v.originalCleanerId && v.originalCleanerId !== v.cleanerId;
                  const orphan = absent; // still assigned to the sick cleaner
                  const style = orphan
                    ? "stripe border-signal text-ink"
                    : substitute
                      ? "border-sub bg-sub text-white"
                      : "border-ink bg-white";
                  return (
                    <div
                      key={v.id}
                      className={`enter absolute top-2 bottom-2 overflow-hidden border-2 px-2 py-1 text-xs leading-tight ${style}`}
                      style={{ left: `${pct(v.startMin)}%`, width: `${pct(v.startMin + v.durationMin) - pct(v.startMin)}%` }}
                      title={`${fmtTime(v.startMin)} ${cust?.name}, ${cust?.district}`}
                    >
                      <div className="font-semibold">
                        {fmtTime(v.startMin)} {cust?.district}
                      </div>
                      <div className="truncate">
                        {substitute ? `tuuraa: ${cleanerName(v.originalCleanerId)}` : cust?.name}
                      </div>
                      {v.needsDoorConfirmation && (
                        <div className="mt-0.5 inline-block bg-signal px-1 font-semibold text-white">ovi varmistettava</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
