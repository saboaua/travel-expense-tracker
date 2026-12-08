import { NextResponse } from "next/server";
import { auditLink, openLink, registerWrongCode, startSession } from "@/lib/leave/link/server";
import { badInput, linkHeaders, linkJson, lockedOut, serverError } from "@/lib/leave/link/errors";
import { decryptTotp } from "@/lib/leave/link/crypto";
import { verifyTotp } from "@/lib/leave/link/totp";
import { hashBackup, looksLikeBackup } from "@/lib/leave/link/backup";

export const dynamic = "force-dynamic";

/** Signs a phone in with the 6-digit code ({code}) or a single-use backup code ({backup}). Five wrong tries lock the page until HR resets the code. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await openLink(request, token, "code", { ip: 30, token: 40 });
  if (ctx instanceof Response) return ctx;
  try {
    if (ctx.access.locked_at) return lockedOut();
    if (!ctx.access.totp_confirmed_at || !ctx.access.totp_enc) return linkJson({ error: "Set up your code first.", code: "setup" }, { status: 409 });
    const b = (await request.json().catch(() => null)) as { code?: unknown; backup?: unknown } | null;
    let good = false, backup = false;
    if (typeof b?.backup === "string") {
      if (!looksLikeBackup(b.backup)) return badInput("Enter the 8 characters of a backup code.");
      backup = true;
      const r = await ctx.db.rpc("leave_link_use_backup", { p_member: ctx.member.id, p_hash: hashBackup(b.backup) });
      if (r.error) return serverError();
      good = r.data === true;
    } else if (typeof b?.code === "string") {
      if (!/^\d{6}$/.test(b.code.replace(/\s/g, ""))) return badInput("Enter the 6 digits from your code app.");
      const secret = decryptTotp(ctx.access.totp_enc);
      if (!secret) return serverError();
      const step = verifyTotp(secret, b.code, Date.now(), ctx.access.totp_last_step);
      if (step !== null) {
        const r = await ctx.db.rpc("leave_link_use_step", { p_member: ctx.member.id, p_step: step });
        if (r.error) return serverError();
        good = r.data === true; // false: someone used this code a moment ago (replay)
      }
    } else return badInput();
    if (!good) return await registerWrongCode(ctx);
    const res = NextResponse.json({ ok: true }, { headers: linkHeaders });
    await startSession(ctx, request, res);
    if (backup) await auditLink(ctx.db, ctx.member.org_id, null, "BACKUP_USED", ctx.member.id);
    return res;
  } catch (e) { console.error("[leave link code]", e instanceof Error ? e.message : e); return serverError(); }
}
