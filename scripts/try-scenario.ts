import { generateDemoData } from "../src/lib/demo/generate";
import { planAbsence } from "../src/lib/planner/planner";
import { fmtTime } from "../src/lib/planner/time";
const data = generateDemoData(process.argv[2] ?? "2026-12-03");
const plan = planAbsence({ date: data.demoDate, absentCleanerId: data.scenarioCleanerId, cleaners: data.cleaners, customers: data.customers, visits: data.visits, history: data.history, nowMin: 405 });
const cust = new Map(data.customers.map(c=>[c.id,c]));
const vis = new Map(data.visits.map(v=>[v.id,v]));
for (const a of plan.assignments) { const v=vis.get(a.visitId)!; const c=cust.get(v.customerId)!;
  console.log(`${fmtTime(v.startMin)} ${c.district} ${c.name} -> ${a.chosen.cleanerId} @${fmtTime(a.chosen.newStartMin)} cost ${a.chosen.totalCost}`, a.chosen.lines.map(l=>l.label+" "+l.eur).join(" | "), " alts:", a.alternatives.map(x=>x.cleanerId+":"+x.totalCost).join(","));
}
for (const r of plan.reschedules) { const v=vis.get(r.visitId)!; console.log("RESCHED", fmtTime(v.startMin), cust.get(v.customerId)!.district, r.proposal, r.reasons.map(x=>x.cleanerId+": "+x.reason).join("; ")); }
console.log(plan.summary);
// rejections for allergy visit
