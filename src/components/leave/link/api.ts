/**
 * Every network call of the leave link feature lives in this one file, typed, so a change to an answer's shape is fixed here and nowhere else.
 * The employee calls (/api/leave/l/<token>/...) carry the link in the address and the session cookie the server set; they never use the Supabase browser client.
 * The owner calls (/api/leave/link, /api/leave/invite) are the signed-in routes.
 * Shapes follow /home/claude/leave-link-contract.md; fields the contract does not name are marked "assumed" and are optional where the page can live without them.
 */
import { classifyFailure, type CodeFailure, type LinkStep } from "@/lib/leave/link-ui";
import type { DayPart } from "@/lib/leave/days";

export type Result<T> = { ok: true; data: T } | ({ ok: false; status: number; error: string | null } & CodeFailure);

async function call<T>(method: "GET" | "POST", url: string, body?: unknown): Promise<Result<T>> {
  try {
    const r = await fetch(url, { method, cache: "no-store", credentials: "same-origin", referrerPolicy: "no-referrer", ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
    const j = (await r.json().catch(() => null)) as unknown;
    if (r.ok) return { ok: true, data: j as T };
    const e = j && typeof j === "object" ? (j as { error?: unknown }).error : null;
    return { ok: false, status: r.status, error: typeof e === "string" ? e : null, ...classifyFailure(r.status, j) };
  } catch {
    return { ok: false, status: 0, error: null, ...classifyFailure(0, null) };
  }
}

/* ---------- employee side ---------- */

const base = (token: string) => `/api/leave/l/${encodeURIComponent(token)}`;

/** GET /state. `person` is assumed (not in the contract): the employee's name for "Time off for ...". `contact` is assumed too: how to reach HR. */
export type LinkState = { step: LinkStep; org?: { name: string; logo: string | null } | null; person?: { name: string } | null; contact?: { email?: string | null; phone?: string | null } | null };
export const getState = (token: string) => call<LinkState>("GET", `${base(token)}/state`);

export type SetupStart = { secret: string; otpauthUri: string; qrDataUrl: string };
export const startSetup = (token: string) => call<SetupStart>("POST", `${base(token)}/setup/start`, {});
export const verifySetup = (token: string, code: string) => call<{ backupCodes: string[] }>("POST", `${base(token)}/setup/verify`, { code });
/** Signs in with the 6-digit code, or with one backup code. The server sets the session cookie. */
export const submitCode = (token: string, x: { code: string } | { backup: string }) => call<{ ok?: boolean; backupLeft?: number }>("POST", `${base(token)}/code`, x);

export type LinkBalance = { given: number; carried: number; taken: number; closed: number; pending: number; left: number; available: number; /** days the year started with; assumed, else given + carried */ total?: number };
export type LinkRequest = { id: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; mid_part?: DayPart; days: number; status: "pending" | "approved" | "declined" | "cancelled"; note: string | null; decision_note: string | null; /** the approved request this one would replace (a move) */ moves_request?: string | null; /** assumed: who answered, and when */ decided_by_name?: string | null; decided_at?: string | null; created_at: string };
export type LinkSick = { id: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; days: number; status: "reported" | "confirmed" | "dismissed" | "cancelled"; note: string | null; decision_note?: string | null; decided_by_name?: string | null; created_at: string };
export type LinkHelpTopic = { id: string; slug?: string; title: string; body: string };
/** GET /data: the contract lists the contents (own balance, own requests with status and approver note, own sick reports, holidays and closures, help topics); the field names are assumed. */
export type LinkData = {
  today: string;
  year: number;
  person: { name: string; approverName: string | null };
  balance: LinkBalance | null; // null: not on the vacation schedule
  requests: LinkRequest[];
  sick: LinkSick[];
  holidays: { holiday_date: string; name: string }[];
  closed: { closed_date: string; part: DayPart; name: string; /** false: the company absorbs it */ deducts?: boolean }[];
  help: LinkHelpTopic[];
};
/** What the server sends for GET /data (see src/lib/leave/link/README.md); getData turns it into LinkData. */
type ServerData = {
  today: string; year: number; me: { first_name: string | null; last_name: string | null };
  balance: (Omit<LinkBalance, "total"> & { bonus?: number; extra?: number }) | null;
  requests: LinkRequest[]; sick: LinkSick[]; holidays: LinkData["holidays"]; closures: LinkData["closed"];
  help: { slug: string; title: string; body: string }[];
};
export async function getData(token: string): Promise<Result<LinkData>> {
  const r = await call<ServerData>("GET", `${base(token)}/data`);
  if (!r.ok) return r;
  const d = r.data;
  const name = [d.me?.first_name, d.me?.last_name].filter(Boolean).join(" ").trim();
  return { ...r, data: { today: d.today, year: d.year, person: { name, approverName: null }, balance: d.balance, requests: d.requests, sick: d.sick, holidays: d.holidays, closed: d.closures, help: d.help.map((h) => ({ id: h.slug, slug: h.slug, title: h.title, body: h.body })) } };
}

export type RangeBody = { from: string; to: string; fromPart: DayPart; toPart: DayPart; /** the days in between (vacation only) */ midPart?: DayPart; note?: string };
export const submitRequest = (token: string, b: RangeBody) => call<{ ok?: boolean; status?: string }>("POST", `${base(token)}/requests`, { action: "submit", ...b });
export const editRequest = (token: string, requestId: string, b: RangeBody) => call<{ ok?: boolean }>("POST", `${base(token)}/requests`, { action: "edit", requestId, ...b });
export const moveRequest = (token: string, requestId: string, b: RangeBody) => call<{ ok?: boolean; id?: string }>("POST", `${base(token)}/requests`, { action: "move", requestId, ...b });
export const cancelRequest = (token: string, requestId: string) => call<{ ok?: boolean }>("POST", `${base(token)}/requests`, { action: "cancel", requestId });
export const reportSick = (token: string, b: RangeBody) => call<{ ok?: boolean; status?: string }>("POST", `${base(token)}/sick`, { action: "report", ...b });
export const cancelSick = (token: string, sickId: string) => call<{ ok?: boolean }>("POST", `${base(token)}/sick`, { action: "cancel", sickId });

/* ---------- owner / HR side ---------- */

export type LinkActionAnswer = { ok?: boolean; link?: string; emailed?: boolean; error?: string };
export type OwnerResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function owner<T>(url: string, body: unknown, fallback: string): Promise<OwnerResult<T>> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return r.ok ? { ok: true, data: j } : { ok: false, error: j.error ?? fallback };
  } catch { return { ok: false, error: "Could not reach the server. Try again." }; }
}

/** POST /api/leave/link: send returns the same link (and can email it), replace gives a new link and ends the old one, reset clears the code. */
export const linkAction = (action: "send" | "replace" | "reset", orgId: string, memberId: string, email = false) =>
  owner<LinkActionAnswer>("/api/leave/link", { action, orgId, memberId, ...(email ? { email: true } : {}) }, "That did not work. Try again.");

export type AddLinkPerson = { orgId: string; email: string; approverId: string | null; days: number | null; start: string; firstName: string; lastName: string; companyNumber: string };
/** POST /api/leave/invite with access "link": the contract answers {memberId, link}; the signed-in route also answers `id`. */
export const addLinkPerson = (b: AddLinkPerson) =>
  owner<{ memberId?: string; id?: string; link?: string; personError?: string }>("/api/leave/invite", { ...b, role: "employee", access: "link", onSchedule: true, canApprove: false, canExport: false, approvesOwn: false }, "Could not add that person.");
