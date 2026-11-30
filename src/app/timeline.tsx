import { fmtTime } from "@/lib/planner/time";
import type { Cleaner, Customer } from "@/lib/planner/types";
import type { VisitView } from "@/lib/view";
import { Avatar } from "./ui";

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
          const load = own.reduce((s, v) => s + v.durationMin, 0);
          return (
            <div
              key={c.id}
              className={`grid grid-cols-[13rem_1fr] border-b border-line last:border-b-0 ${absent ? "bg-signal-soft" : ""}`}
            >
              <div className="flex items-center gap-3 px-5 py-3">
                <Avatar name={c.name} tone={absent ? "signal" : "neutral"} />
                <div className="min-w-0">
                  <div className={`truncate text-sm font-semibold ${absent ? "text-signal" : ""}`}>{c.name}</div>
                  <div className="text-xs text-muted">
                    {absent
                      ? "Sairaana"
                      : own.length === 0
                        ? "Ei keikkoja"
                        : `${own.filter((v) => v.status === "done").length}/${own.length} tehty, ${(load / 60).toLocaleString("fi-FI")} h`}
                  </div>
                </div>
              </div>
              <div className="relative mr-5 h-16">
                {HOURS.map((h) => (
                  <div key={h} aria-hidden className="absolute inset-y-0 border-l border-line" style={{ left: `${pct(h * 60)}%` }} />
                ))}
                {own.map((v) => {
                  const cust = customers.get(v.customerId);
                  const substitute = v.originalCleanerId !== null && v.originalCleanerId !== v.cleanerId;
                  // Progress wins over "substitute": what is happening now matters most
                  const orphan = absent && v.status === "scheduled";
                  const style = orphan
                    ? "stripe border-signal text-ink"
                    : v.status === "done"
                      ? "border-line bg-bg text-muted"
                      : v.status === "in_progress"
                        ? "border-2 border-primary bg-primary-soft text-ink"
                        : substitute
                          ? "border-primary bg-primary text-white"
                          : "border-line bg-surface text-ink";
                  const onPrimary = substitute && v.status === "scheduled" && !orphan;
                  return (
                    <div
                      key={v.id}
                      className={`enter absolute top-2 bottom-2 overflow-hidden rounded-md border px-2 py-1 text-xs leading-tight ${style}`}
                      style={{ left: `calc(${pct(v.startMin)}% + 2px)`, width: `calc(${pct(v.startMin + v.durationMin) - pct(v.startMin)}% - 4px)` }}
                      title={`${fmtTime(v.startMin)}–${fmtTime(v.startMin + v.durationMin)} ${cust?.name}, ${cust?.district}`}
                    >
                      <div className="flex items-center gap-1 truncate font-semibold">
                        <span>{fmtTime(v.startMin)}</span>
                        <span className="truncate">{cust?.district}</span>
                      </div>
                      <div className={`truncate ${onPrimary ? "text-white" : v.status === "in_progress" ? "font-medium text-primary" : "text-muted"}`}>
                        {v.status === "done"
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
