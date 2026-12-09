import { NextResponse } from "next/server";
import { isUuid } from "@/lib/uuid";
import { isDayPart, isIsoDate } from "@/lib/leave/days";
import { notifyLeave } from "@/lib/leave/notify";
import { badInput, linkJson, needSession, serverError } from "@/lib/leave/link/errors";
import { hasSession, linkDbError, openLink } from "@/lib/leave/link/server";

export const dynamic = "force-dynamic";

/** Ask for vacation, change a waiting request, move an approved one, or take a request back (cancel a waiting one, retract an approved one that has not started). Only this person's own; the database applies the same rules as for signed-in people. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await openLink(request, token, "requests", { ip: 60, token: 60 }, 3600);
  if (ctx instanceof Response) return ctx;
  try {
    if (ctx.access.locked_at) return linkJson({ error: "This page is locked.", code: "locked" }, { status: 423 });
    if (!(await hasSession(ctx, request))) return needSession();
    const b = (await request.json().catch(() => null)) as { action?: unknown; from?: unknown; fromPart?: unknown; to?: unknown; toPart?: unknown; midPart?: unknown; note?: unknown; requestId?: unknown } | null;
    if (!b) return badInput();
    const { db, member } = ctx;
    const origin = new URL(request.url).origin;
    if (b.action === "submit") {
      if (!isIsoDate(b.from) || !isIsoDate(b.to) || !isDayPart(b.fromPart) || !isDayPart(b.toPart)) return badInput("Check the dates.");
      if (b.midPart !== undefined && !isDayPart(b.midPart)) return badInput("Check the dates.");
      const r = await db.rpc("leave_link_submit", { p_member: member.id, p_from: b.from, p_fp: b.fromPart, p_to: b.to, p_tp: b.toPart, p_mid: b.midPart ?? "full", p_note: typeof b.note === "string" ? b.note.slice(0, 300) : null });
      if (r.error) return linkDbError(r.error.message);
      const id = String(r.data);
      const { data: q } = await db.from("leave_requests").select("status").eq("id", id).maybeSingle();
      const status = (q as { status?: string } | null)?.status ?? "pending";
      await notifyLeave(status === "pending" ? "requested" : "approved", member.org_id, member.id, "", origin, id);
      return NextResponse.json({ ok: true, id, status }, { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
    }
    if (b.action === "edit") {
      if (!isUuid(b.requestId) || !isIsoDate(b.from) || !isIsoDate(b.to) || !isDayPart(b.fromPart) || !isDayPart(b.toPart)) return badInput("Check the dates.");
      if (b.midPart !== undefined && !isDayPart(b.midPart)) return badInput("Check the dates.");
      const r = await db.rpc("leave_link_edit", { p_member: member.id, p_request: b.requestId, p_from: b.from, p_fp: b.fromPart, p_to: b.to, p_tp: b.toPart, p_mid: b.midPart ?? "full", p_note: typeof b.note === "string" ? b.note.slice(0, 300) : null });
      if (r.error) return linkDbError(r.error.message);
      await notifyLeave("edited", member.org_id, member.id, "", origin, b.requestId);
      return linkJson({ ok: true });
    }
    if (b.action === "move") {
      if (!isUuid(b.requestId) || !isIsoDate(b.from) || !isIsoDate(b.to) || !isDayPart(b.fromPart) || !isDayPart(b.toPart)) return badInput("Check the dates.");
      if (b.midPart !== undefined && !isDayPart(b.midPart)) return badInput("Check the dates.");
      const r = await db.rpc("leave_link_move", { p_member: member.id, p_request: b.requestId, p_from: b.from, p_fp: b.fromPart, p_to: b.to, p_tp: b.toPart, p_mid: b.midPart ?? "full", p_note: typeof b.note === "string" ? b.note.slice(0, 300) : null });
      if (r.error) return linkDbError(r.error.message);
      const id = String(r.data);
      await notifyLeave("move_requested", member.org_id, member.id, "", origin, id); // a link person's move always waits for an answer
      return linkJson({ ok: true, id });
    }
    if (b.action === "cancel") {
      if (!isUuid(b.requestId)) return badInput();
      const { data: before } = await db.from("leave_requests").select("status").eq("id", b.requestId).eq("member_id", member.id).maybeSingle(); // an approved one being cancelled is a retraction
      const r = await db.rpc("leave_link_cancel", { p_member: member.id, p_request: b.requestId });
      if (r.error) return linkDbError(r.error.message);
      if ((before as { status?: string } | null)?.status === "approved") await notifyLeave("retracted", member.org_id, member.id, "", origin, b.requestId); // the person did it themselves: no email to them
      return linkJson({ ok: true });
    }
    return badInput();
  } catch (e) { console.error("[leave link requests]", e instanceof Error ? e.message : e); return serverError(); }
}
