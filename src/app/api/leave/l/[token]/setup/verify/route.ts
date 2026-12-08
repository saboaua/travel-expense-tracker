import { NextResponse } from "next/server";
import { auditLink, openLink, startSession } from "@/lib/leave/link/server";
import { badInput, gone, linkHeaders, linkJson, serverError, wrongCode } from "@/lib/leave/link/errors";
import { decryptTotp } from "@/lib/leave/link/crypto";
import { verifyTotp } from "@/lib/leave/link/totp";
import { hashBackup, newBackupCodes } from "@/lib/leave/link/backup";

export const dynamic = "force-dynamic";

/** Confirms the first code from the authenticator app, gives the eight backup codes once and signs this phone in. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await openLink(request, token, "verify", { ip: 30, token: 30 });
  if (ctx instanceof Response) return ctx;
  try {
    const b = (await request.json().catch(() => null)) as { code?: unknown } | null;
    if (ctx.access.locked_at) return gone();
    if (ctx.access.totp_confirmed_at) return linkJson({ error: "The code is already set up.", code: "already_set_up" }, { status: 409 });
    if (typeof b?.code !== "string" || !/^\d{6}$/.test(b.code.replace(/\s/g, ""))) return badInput("Enter the 6 digits from your code app.");
    const secret = ctx.access.totp_enc ? decryptTotp(ctx.access.totp_enc) : null;
    if (!secret) return badInput("Start the setup first.");
    const step = verifyTotp(secret, b.code, Date.now(), null);
    if (step === null) return wrongCode();
    const codes = newBackupCodes();
    const ok = await ctx.db.rpc("leave_link_confirm", { p_member: ctx.member.id, p_hashes: codes.map(hashBackup), p_step: step });
    if (ok.error) return serverError();
    if (ok.data !== true) return linkJson({ error: "The code is already set up.", code: "already_set_up" }, { status: 409 });
    const res = NextResponse.json({ backupCodes: codes }, { headers: linkHeaders });
    await startSession(ctx, request, res);
    await auditLink(ctx.db, ctx.member.org_id, null, "CODE_SET", ctx.member.id);
    return res;
  } catch (e) { console.error("[leave link verify]", e instanceof Error ? e.message : e); return serverError(); }
}
