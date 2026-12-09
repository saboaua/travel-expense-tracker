import { ROLE_LABEL, isRole } from "@/lib/leave/permissions";
import { rangeText } from "@/lib/leave/format";
import type { DayPart } from "@/lib/leave/days";

export type AuditRow = { id: string; actor_id: string | null; table_name: string; action: "INSERT" | "UPDATE" | "DELETE" | string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string };
/** `request` finds a vacation request by id (its stored values) so a move can name the old dates; leave it out and the text names only the new ones. */
export type AuditCtx = { member: (memberId: unknown) => string; actor: (userId: string | null) => string; request?: (requestId: unknown) => Record<string, unknown> | null };
export type AuditGroup = "people" | "vacation" | "sick" | "calendar" | "settings" | "days";
export const AUDIT_GROUPS: { id: AuditGroup | "all"; label: string }[] = [
  { id: "all", label: "Everything" }, { id: "people", label: "People" }, { id: "vacation", label: "Vacation" }, { id: "sick", label: "Sick" },
  { id: "calendar", label: "Holidays" }, { id: "days", label: "Days" }, { id: "settings", label: "Settings" },
];

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => Number(v ?? 0);
const days = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} ${Math.abs(n) === 1 ? "day" : "days"}`;
const span = (r: Record<string, unknown>) => rangeText(str(r.from_date), (str(r.from_part) || "full") as DayPart, str(r.to_date), (str(r.to_part) || "full") as DayPart, (str(r.mid_part) || "full") as DayPart);

/** Ledger lines the system writes all day long (taken, closed, give-backs). The basic history leaves them out. */
export const isLedgerNoise = (r: Pick<AuditRow, "table_name" | "after" | "before">) => r.table_name === "leave_ledger" && ["taken", "closed", "giveback"].includes(str((r.after ?? r.before)?.kind));

/** One plain sentence for one change, and the group it belongs to. Never includes notes or reasons. */
export function describeAudit(r: AuditRow, c: AuditCtx): { text: string; group: AuditGroup } {
  const a = r.after ?? {}, b = r.before ?? {}, row = r.action === "DELETE" ? b : a;
  const by = c.actor(r.actor_id);
  switch (r.table_name) {
    case "leave_members": {
      const who = str(row.email) ? str(row.email).split("@")[0] : "Someone";
      if (r.action === "INSERT") return { group: "people", text: str(row.role) === "owner" ? `${who} started the business` : `${by} added ${who} as ${isRole(row.role) ? ROLE_LABEL[row.role] : "a member"}` };
      if (b.status !== a.status && a.status === "removed") return { group: "people", text: `${by} removed ${who}` };
      if (b.status !== a.status && a.status === "joined") return { group: "people", text: `${who} joined` };
      if (b.role !== a.role) return { group: "people", text: `${by} changed ${who} to ${isRole(a.role) ? ROLE_LABEL[a.role] : "another role"}` };
      if (b.approver_id !== a.approver_id) return { group: "people", text: `${by} changed who answers for ${who}` };
      return { group: "people", text: `${by} updated ${who}` };
    }
    case "leave_requests": {
      const who = c.member(row.member_id);
      // a move that became approved: the old days were swapped for the new ones
      if (a.moves_request && a.status === "approved" && (r.action === "INSERT" || b.status !== "approved")) {
        const old = c.request?.(a.moves_request);
        return { group: "vacation", text: `${by} moved ${who}'s vacation ${old ? `from ${span(old)} ` : ""}to ${span(a)}` };
      }
      if (r.action === "INSERT" && a.moves_request) return { group: "vacation", text: `${who} asked to move vacation to ${span(a)} (${days(num(a.days))})` };
      if (r.action === "INSERT") return { group: "vacation", text: a.status === "approved" ? `${by} entered ${span(a)} for ${who}, approved` : `${who} asked for ${span(a)} (${days(num(a.days))})` };
      if (b.status !== a.status) return { group: "vacation", text: `${span(a)} for ${who}: ${str(a.status)} by ${by}` };
      if (["from_date", "from_part", "to_date", "to_part", "mid_part"].some((k) => b[k] !== a[k])) return { group: "vacation", text: `${by} changed ${who}'s request to ${span(a)} (${days(num(a.days))})` };
      return { group: "vacation", text: `${by} updated ${who}'s request` };
    }
    case "leave_sick": {
      const who = c.member(row.member_id);
      if (r.action === "INSERT") return { group: "sick", text: a.status === "confirmed" ? `${by} entered sick leave for ${who}, confirmed` : `${who} reported sick (${span(a)})` };
      if (b.status !== a.status) return { group: "sick", text: `Sick leave for ${who}: ${str(a.status) === "dismissed" ? "not confirmed" : str(a.status)} by ${by}` };
      return { group: "sick", text: `${by} updated sick leave for ${who}` };
    }
    case "leave_ledger": {
      const who = c.member(row.member_id), n = days(Math.abs(num(row.days))), k = str(row.kind);
      const label = k === "adjust" ? `${by} adjusted ${who}'s days by ${num(row.days) > 0 ? "+" : "-"}${n}` : k === "bonus" ? `Bonus ${num(row.days) < 0 ? "taken back from" : "added for"} ${who} (${n})` : k === "carry" ? `${n} carried forward for ${who}` : k === "allowance" ? `${n} added for ${who} for ${row.year}` : k === "taken" ? `${n} taken off ${who}` : k === "closed" ? `Company closed: ${n} off ${who}` : `${n} given back to ${who}`;
      return { group: "days", text: r.action === "DELETE" ? `${label} (removed)` : label };
    }
    case "leave_link": {
      const who = c.member(a.member_id);
      const act = str(r.action);
      const text = act === "SEND" ? `${by} sent ${who}'s link` : act === "REPLACE" ? `${by} replaced ${who}'s link` : act === "RESET" ? `${by} reset ${who}'s code`
        : act === "CODE_SET" ? `${who} set up their code` : act === "LOCKED" ? `${who}'s page was locked after 5 wrong codes` : act === "BACKUP_USED" ? `${who} signed in with a backup code` : `${by} changed ${who}'s link`;
      return { group: "people", text };
    }
    case "leave_holidays": return { group: "calendar", text: `${by} ${r.action === "DELETE" ? "removed" : r.action === "INSERT" ? "added" : "changed"} the holiday ${str(row.name)}` };
    case "leave_closed_days": return { group: "calendar", text: `${by} ${r.action === "DELETE" ? "removed" : r.action === "INSERT" ? "added" : "changed"} the closed day ${str(row.name)}` };
    case "leave_notify_rules": return { group: "settings", text: `${by} ${r.action === "DELETE" ? "removed" : "added"} a notice rule` };
    case "leave_org_plans": return { group: "settings", text: `The plan was changed by ${by}` };
    case "leave_org_features": return { group: "settings", text: `A feature switch was ${r.action === "DELETE" ? "reset" : "set"} by ${by}` };
    case "leave_orgs": return { group: "settings", text: r.action === "INSERT" ? `${by} created the business` : `${by} changed the business settings` };
    default: return { group: "settings", text: `${by} made a change` };
  }
}
