import { roleChoices, roleExtras } from "../src/components/leave/RolesPanel";
let fails = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.error("FAIL", m, JSON.stringify(a), JSON.stringify(b)); } };
const roles = [
  { id: "a", name: "Supervisor", base: "approver" as const, can_approve: true, can_export: false, approves_own: false },
  { id: "b", name: "Payroll", base: "hr" as const, can_approve: false, can_export: true, approves_own: false },
];
const owner = roleChoices(roles, "owner").map((c) => c.value);
const hr = roleChoices(roles, "hr").map((c) => c.value);
eq(owner, ["hr", "approver", "employee", "view", "r:a", "r:b"], "the owner can give every role, custom ones after the built-in ones");
eq(hr, ["approver", "employee", "view", "r:a"], "HR cannot give HR or an HR-based role");
eq(roleExtras(roles[0]), "can approve", "extras in words");
eq(roleExtras({ can_approve: false, can_export: false, approves_own: false }), "", "no extras");
if (fails) process.exit(1);
console.log("leave-roles ok");
