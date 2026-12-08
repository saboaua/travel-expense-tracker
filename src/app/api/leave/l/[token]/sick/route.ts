import { isUuid } from "@/lib/uuid";
import { isDayPart, isIsoDate } from "@/lib/leave/days";
import { notifyLeave } from "@/lib/leave/notify";
import { badInput, linkJson, needSession, serverError } from "@/lib/leave/link/errors";
import { hasSession, linkDbError, openLink } from "@/lib/leave/link/server";

export const dynamic = "force-dynamic";

/** Report sick ({action:"report"}) or take a report back ({action:"cancel", sickId}). Only this person's own. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await openLink(request, token, "sick", { ip: 60, token: 60 }, 3600);
  if (ctx instanceof Response) return ctx;
  try {
    if (ctx.access.locked_at) return linkJson({ error: "This page is locked.", code: "locked" }, { status: 423 });
    if (!(await hasSession(ctx, request))) return needSession();
    const b = (await request.json().catch(() => null)) as { action?: unknown; from?: unknown; fromPart?: unknown; to?: unknown; toPart?: unknown; note?: unknown; sickId?: unknown } | null;
    if (!b) return badInput();
    const { db, member } = ctx;
    const origin = new URL(request.url).origin;
    if (b.action === "report") {
      if (!isIsoDate(b.from) || !isIsoDate(b.to) || !isDayPart(b.fromPart) || !isDayPart(b.toPart)) return badInput("Check the dates.");
      const r = await db.rpc("leave_link_report_sick", { p_member: member.id, p_from: b.from, p_fp: b.fromPart, p_to: b.to, p_tp: b.toPart, p_note: typeof b.note === "string" ? b.note.slice(0, 300) : null });
      if (r.error) return linkDbError(r.error.message);
      await notifyLeave("sick_reported", member.org_id, member.id, "", origin);
      return linkJson({ ok: true, id: r.data, status: "reported" });
    }
    if (b.action === "cancel") {
      if (!isUuid(b.sickId)) return badInput();
      const r = await db.rpc("leave_link_cancel_sick", { p_member: member.id, p_sick: b.sickId });
      if (r.error) return linkDbError(r.error.message);
      return linkJson({ ok: true });
    }
    return badInput();
  } catch (e) { console.error("[leave link sick]", e instanceof Error ? e.message : e); return serverError(); }
}
