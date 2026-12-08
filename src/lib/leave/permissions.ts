/** Who may do what in a business. One table, used by the screens, the routes and the tests; the database repeats the rules that protect data. */

export type Role = "owner" | "hr" | "approver" | "employee" | "view";
export const ROLES: readonly Role[] = ["owner", "hr", "approver", "employee", "view"];
export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", hr: "HR", approver: "Approver", employee: "Employee", view: "View only" };
export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);
/** Roles that can be given to someone else. There is only ever one owner. */
export const ASSIGNABLE_ROLES: readonly Role[] = ["hr", "approver", "employee", "view"];

export type Person = { role: Role; can_approve?: boolean; can_export?: boolean; approves_own?: boolean };

export type Action =
  | "billing" | "manage_people" | "edit_allowance" | "manage_calendar" | "notify_settings" | "enter_vacation_for_others" | "enter_sick_for_others"
  | "approve" | "confirm_sick" | "export" | "request" | "see_own_balance" | "team_calendar" | "see_sick_detail" | "read_audit";

const staff = (p: Person) => p.role === "owner" || p.role === "hr";

/** Does this role allow the action? (Plan features, such as export, are checked separately.) */
export function can(p: Person, action: Action): boolean {
  switch (action) {
    case "billing": return p.role === "owner";
    case "manage_people": case "edit_allowance": case "manage_calendar": case "notify_settings": case "enter_vacation_for_others": case "read_audit": return staff(p);
    case "enter_sick_for_others": case "confirm_sick": case "see_sick_detail": return staff(p) || p.role === "approver";
    case "approve": return p.role === "owner" || p.role === "approver" || (p.role !== "view" && !!p.can_approve);
    case "export": return staff(p) || !!p.can_export;
    case "request": case "see_own_balance": return p.role !== "view";
    case "team_calendar": return true;
  }
}

/** May the actor change this person's role, extras, approver or balance, or remove them? The owner can't be changed; only the owner manages HR. */
export function canManage(actor: Person, target: Person): boolean {
  if (!staff(actor)) return false;
  if (target.role === "owner") return false;
  if (target.role === "hr") return actor.role === "owner";
  return true;
}

/** HR can't change their own balance; only the owner can. */
export const canEditBalanceOf = (actor: Person, same: boolean) => staff(actor) && (!same || actor.role === "owner");

/** Is a request from this person answered by someone else, or instant? */
export function selfApproves(mode: "approvers" | "self" | "mixed", p: Person): boolean {
  return mode === "self" || (mode === "mixed" && !!p.approves_own);
}

/** Does the request form offer "Approve right away"? The owner always; a person who may approve their own in Mixed mode. Otherwise the request waits in Approvals. */
export const offersApproveNow = (mode: "approvers" | "self" | "mixed", p: Person): boolean => p.role === "owner" || (mode === "mixed" && !!p.approves_own);
