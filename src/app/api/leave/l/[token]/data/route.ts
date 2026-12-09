import { balanceOf, type LedgerLine } from "@/lib/leave/allowance";
import { linkJson, needSession, serverError } from "@/lib/leave/link/errors";
import { hasSession, loadOrg, openLink } from "@/lib/leave/link/server";

export const dynamic = "force-dynamic";

const REQUEST_COLS = "id, from_date, from_part, to_date, to_part, mid_part, days, status, note, decided_by, decision_note, created_at, moves_request";
const SICK_COLS = "id, from_date, from_part, to_date, to_part, days, status, note, created_at";
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Everything the signed-in page needs about this one person. Nothing about anyone else. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await openLink(request, token, "data");
  if (ctx instanceof Response) return ctx;
  try {
    if (ctx.access.locked_at) return linkJson({ error: "This page is locked.", code: "locked" }, { status: 423 });
    if (!(await hasSession(ctx, request))) return needSession();
    const { db, member } = ctx;
    const org = await loadOrg(db, member.org_id);
    const today = day(new Date(Date.now() + (await offsetMs(org.timezone))));
    const year = Number(today.slice(0, 4));
    const from = day(new Date(Date.UTC(year - 1, 0, 1))), to = day(new Date(Date.UTC(year + 2, 0, 1)));
    const [ledger, left, pending, reqs, sick, holidays, closures, help] = await Promise.all([
      db.from("leave_ledger").select("kind, days").eq("member_id", member.id).eq("year", year).limit(2000),
      db.rpc("leave_year_balance", { p_member: member.id, p_year: year }),
      db.rpc("leave_year_pending", { p_member: member.id, p_year: year, p_except: null }),
      db.from("leave_requests").select(REQUEST_COLS).eq("member_id", member.id).gte("to_date", from).order("from_date", { ascending: false }).limit(200),
      db.from("leave_sick").select(SICK_COLS).eq("member_id", member.id).gte("to_date", from).order("from_date", { ascending: false }).limit(200),
      db.from("leave_holidays").select("holiday_date, name").eq("org_id", member.org_id).gte("holiday_date", from).lt("holiday_date", to).order("holiday_date").limit(500),
      db.from("leave_closed_days").select("closed_date, part, name, deducts").eq("org_id", member.org_id).gte("closed_date", from).lt("closed_date", to).order("closed_date").limit(500),
      db.from("help_topics").select("slug, title, summary, body, sort_order").eq("category", "Vacation & sick leave").eq("published", true).like("slug", "leave-link-%").order("sort_order").limit(50),
    ]);
    if (ledger.error || reqs.error || sick.error) return serverError();
    const pend = Number(pending.data ?? 0);
    const b = balanceOf((ledger.data ?? []) as unknown as LedgerLine[], pend);
    const leftDays = left.error ? b.left : Number(left.data ?? 0);
    // names of the people who answered, only theirs (no one else is listed)
    const rows = (reqs.data ?? []) as unknown as { id: string; decided_by: string | null }[];
    const ids = [...new Set(rows.map((r) => r.decided_by).filter((x): x is string => !!x))];
    const names = new Map<string, string>();
    if (ids.length) {
      const m = await db.from("leave_members").select("id, email, first_name, last_name").in("id", ids);
      for (const r of (m.data ?? []) as { id: string; email: string; first_name: string | null; last_name: string | null }[]) names.set(r.id, [r.first_name, r.last_name].filter(Boolean).join(" ") || r.email.split("@")[0]);
    }
    return linkJson({
      today, year,
      me: { first_name: member.first_name, last_name: member.last_name, role: member.role, days_per_year: member.days_per_year },
      org: { name: org.name, logo: org.logo },
      balance: { ...b, left: leftDays, available: leftDays - pend },
      requests: rows.map((r) => ({ ...r, decided_by_name: r.decided_by ? names.get(r.decided_by) ?? null : null, decided_by: undefined })),
      sick: sick.data ?? [],
      holidays: holidays.data ?? [],
      closures: closures.data ?? [],
      help: (help.data ?? []).map((h: { slug: string; title: string; summary: string; body: string }) => ({ slug: h.slug, title: h.title, summary: h.summary, body: h.body })),
    });
  } catch (e) { console.error("[leave link data]", e instanceof Error ? e.message : e); return serverError(); }
}

/** Milliseconds to add to UTC for the business's clock (so "today" is the business's today). */
async function offsetMs(tz: string): Promise<number> {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(now);
    const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - Math.floor(now.getTime() / 1000) * 1000;
  } catch { return 0; }
}
