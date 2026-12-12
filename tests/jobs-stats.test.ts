import { againstPlan, avgOf, timeStats } from "../src/lib/jobs/stats";
import type { Job } from "../src/lib/jobs/jobs";
let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const mk = (o: Partial<Job>): Job => ({ id: Math.random().toString(), client_id: "c", client_name: "A", client_phone: null, client_email: null, client_address: null, kind: "service", job_date: "2026-12-10", start_time: "09:00:00", end_time: "10:00:00", address: null, notes: null, status: "done", member_id: "m1", who: "Maria", ...o } as Job);
const at = (h: number, m: number) => `2026-12-10T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;
const jobs: Job[] = [
  mk({ started_at: at(9, 0), done_at: at(9, 40) }),                       // Maria, service, 40 of 60 planned
  mk({ started_at: at(11, 0), done_at: at(12, 20), kind: "repair", start_time: "11:00:00", end_time: "12:00:00" }), // Maria, repair, 80 of 60
  mk({ started_at: at(9, 0), done_at: at(9, 50), member_id: "m2", who: "Jon" }), // Jon service 50 of 60
  mk({ member_id: "m2", who: "Jon" }),                                    // done, never started
  mk({ status: "scheduled", started_at: at(9, 0) }),                      // not finished
  mk({ job_date: "2026-11-30", started_at: at(9, 0), done_at: at(9, 30) }), // other month
  mk({ member_id: null, who: null }),                                     // done by nobody, never started
];
const s = timeStats(jobs, "2026-12", "pool");
eq("finished and timed", [s.jobs, s.timed, s.minutes, s.avg, s.planned], [5, 3, 170, 57, 60]);
eq("people, most jobs first", s.byPerson.map((r) => [r.label, r.jobs, r.timed, avgOf(r)]), [["Jon", 2, 1, 50], ["Maria", 2, 2, 60], ["Not assigned", 1, 0, null]]);
eq("types use the trade's names", s.byKind.map((r) => [r.label, r.jobs, avgOf(r)]), [["Pool service", 4, 45], ["Repair", 1, 80]]);
eq("against the plan", [againstPlan(58, 60), againstPlan(75, 60), againstPlan(30, 60), againstPlan(null, 60)], ["as planned", "15 min longer than planned", "30 min quicker than planned", ""]);
eq("an empty month", timeStats([], "2026-12", "pool"), { jobs: 0, timed: 0, minutes: 0, avg: null, planned: null, byPerson: [], byKind: [] });
if (fail) process.exit(1);
console.log("jobs stats ok");
