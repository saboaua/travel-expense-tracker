import { linkJson } from "@/lib/leave/link/errors";
import { hasSession, loadOrg, openLink } from "@/lib/leave/link/server";
import { linkStep } from "@/lib/leave/link/state";

export const dynamic = "force-dynamic";

/** Which screen to show: set up the code, enter the code, locked, ready or gone. A bad link only ever says "gone". */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await openLink(request, token, "state");
  if (ctx instanceof Response) return ctx.status === 404 ? linkJson({ step: "gone" }) : ctx;
  try {
    if (!ctx.access.opened_at) await ctx.db.from("leave_link_access").update({ opened_at: new Date().toISOString() }).eq("member_id", ctx.member.id).is("opened_at", null);
    const [org, session] = await Promise.all([loadOrg(ctx.db, ctx.member.org_id), hasSession(ctx, request)]);
    const step = linkStep({ exists: true, confirmed: !!ctx.access.totp_confirmed_at, locked: !!ctx.access.locked_at, hasSession: session });
    return linkJson({ step, org: { name: org.name, logo: org.logo } });
  } catch (e) { console.error("[leave link state]", e instanceof Error ? e.message : e); return linkJson({ step: "gone" }); }
}
