/**
 * Household: one shared shopping list and the household's grocery spending, for a partner (a Pro feature, covered by the owner's Pro).
 * Pure rules only; the database does the sharing (supabase/migration_household.sql).
 */
import { round2 } from "@/lib/personal/money";

export const HOUSEHOLD_MAX = 5;

export type Member = { user_id: string; role: "owner" | "member"; name: string };
export type HouseholdInfo = { id: string; owner_id: string; currency: string; split_on: boolean; split_from: string | null; active: boolean };
export type State = {
  household: HouseholdInfo | null;
  me: string | null;
  members: Member[];
  invites: { id: string; email: string }[];
  settled: string[];
  myInvites: { id: string; from: string }[];
  canHost: boolean;
};

const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);

/** Reads what household_state() returns. Anything odd counts as "no household". */
export function readState(raw: unknown): State {
  const empty: State = { household: null, me: null, members: [], invites: [], settled: [], myInvites: [], canHost: false };
  if (!raw || typeof raw !== "object") return empty;
  const o = raw as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const myInvites = list(o.my_invites).flatMap((i) => (typeof i.id === "string" ? [{ id: i.id, from: str(i.from, "Someone") }] : []));
  const h = o.household as Record<string, unknown> | null | undefined;
  if (!h || typeof h.id !== "string") return { ...empty, myInvites, canHost: o.can_host === true };
  return {
    household: { id: h.id, owner_id: str(h.owner_id), currency: str(h.currency, "AWG"), split_on: h.split_on === true, split_from: typeof h.split_from === "string" ? h.split_from : null, active: h.active === true },
    me: typeof o.me === "string" ? o.me : null,
    members: list(o.members).flatMap((m) => (typeof m.user_id === "string" ? [{ user_id: m.user_id, role: m.role === "owner" ? ("owner" as const) : ("member" as const), name: str(m.name, "Member") }] : [])),
    invites: list(o.invites).flatMap((i) => (typeof i.id === "string" ? [{ id: i.id, email: str(i.email) }] : [])),
    settled: Array.isArray(o.settled) ? (o.settled as unknown[]).filter((x): x is string => typeof x === "string") : [],
    myInvites,
    canHost: o.can_host === true,
  };
}

/** Who may still be invited: people in plus waiting invites stay under the cap. */
export const roomLeft = (s: State) => Math.max(0, HOUSEHOLD_MAX - s.members.length - s.invites.length);

// ---- the shared list ----
export type ListFilter = "all" | "mine" | "shared";
export type Item = { id: string; user_id: string; household_id: string | null; name: string; done: boolean; done_by?: string | null };

/** Mine = private items of yours; Shared = the household's; All = both. Private items of other people never arrive (the database keeps them back). */
export function filterItems<T extends Item>(items: T[], filter: ListFilter, me: string): T[] {
  if (filter === "shared") return items.filter((i) => i.household_id);
  if (filter === "mine") return items.filter((i) => !i.household_id && i.user_id === me);
  return items;
}
export const counts = (items: Item[], me: string) => ({ all: items.length, mine: filterItems(items, "mine", me).length, shared: filterItems(items, "shared", me).length });
/** Not bought first, bought after, each group in the order added. */
export const orderItems = <T extends Item>(items: T[]): T[] => [...items.filter((i) => !i.done), ...items.filter((i) => i.done)];
export const keyOf = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 300);

// ---- the household's spending ----
export type HReceipt = { id: string; paid_by: string; mine: boolean; store: string; purchase_date: string; total: number; currency: string };
export type PersonSpend = { user_id: string; name: string; paid: number; share: number; net: number };
export type Spending = { currency: string; total: number; people: PersonSpend[]; left: HReceipt[]; counted: HReceipt[] };

/** Totals in the household's currency. Receipts in another currency are listed but left out, like the budget does. net > 0: the others owe this person. */
export function spending(receipts: HReceipt[], members: Member[], currency: string): Spending {
  const counted = receipts.filter((r) => r.currency === currency && Number.isFinite(Number(r.total)));
  const left = receipts.filter((r) => r.currency !== currency);
  const total = round2(counted.reduce((a, r) => a + Number(r.total), 0));
  const n = Math.max(members.length, 1);
  const share = round2(total / n);
  const people = members.map((m) => {
    const paid = round2(counted.filter((r) => r.paid_by === m.user_id).reduce((a, r) => a + Number(r.total), 0));
    return { user_id: m.user_id, name: m.name, paid, share, net: round2(paid - share) };
  });
  return { currency, total, people, left, counted };
}

/** One line for the balance, from the point of view of `me`. Null when nothing is owed. */
export function balanceLine(s: Spending, me: string, fmt: (n: number) => string): { text: string; tone: "owed" | "owe" } | null {
  const mine = s.people.find((p) => p.user_id === me);
  if (!mine || Math.abs(mine.net) < 0.005) return null;
  if (mine.net > 0) {
    const debtors = s.people.filter((p) => p.user_id !== me && p.net < -0.005);
    const who = debtors.length === 1 ? debtors[0].name : "The others";
    return { text: `${who} ${debtors.length === 1 ? "owes" : "owe"} you ${fmt(mine.net)}`, tone: "owed" };
  }
  const creditors = s.people.filter((p) => p.user_id !== me && p.net > 0.005);
  const to = creditors.length === 1 ? creditors[0].name : "the others";
  return { text: `You owe ${to} ${fmt(-mine.net)}`, tone: "owe" };
}

/** The budget line when the cost is split: your share of the household's receipts instead of what you paid. */
export const budgetShare = (s: Spending, me: string) => s.people.find((p) => p.user_id === me)?.share ?? null;

export const monthStartOf = (iso: string) => `${iso.slice(0, 7)}-01`;
export const isSettled = (s: State, month: string) => s.settled.includes(monthStartOf(month));
