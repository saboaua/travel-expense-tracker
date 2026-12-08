import QRCode from "qrcode";
import { badInput, gone, linkJson, serverError } from "@/lib/leave/link/errors";
import { decryptTotp, encryptTotp } from "@/lib/leave/link/crypto";
import { loadLink, loadOrg, openLink } from "@/lib/leave/link/server";
import { newTotpSecret, otpauthUri } from "@/lib/leave/link/totp";

export const dynamic = "force-dynamic";

/** The secret, the otpauth address and the QR picture for the authenticator app. The same secret comes back until the code is confirmed. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await openLink(request, token, "setup", { ip: 30, token: 30 });
  if (ctx instanceof Response) return ctx;
  try {
    if (ctx.access.locked_at) return gone();
    if (ctx.access.totp_confirmed_at) return linkJson({ error: "The code is already set up.", code: "already_set_up" }, { status: 409 });
    let enc = ctx.access.totp_enc;
    if (!enc) {
      // only the first start writes a secret; a second start at the same moment reads that one
      await ctx.db.from("leave_link_access").update({ totp_enc: encryptTotp(newTotpSecret()) }).eq("member_id", ctx.member.id).is("totp_enc", null).is("totp_confirmed_at", null);
      const again = await loadLink(ctx.db, token);
      enc = again?.access.totp_enc ?? null;
    }
    const secret = enc ? decryptTotp(enc) : null;
    if (!secret) return enc ? badInput() : serverError();
    const org = await loadOrg(ctx.db, ctx.member.org_id);
    const uri = otpauthUri(secret, ctx.member.email, org.name || "Time off");
    const qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 240, errorCorrectionLevel: "M" });
    return linkJson({ secret, otpauthUri: uri, qrDataUrl });
  } catch (e) { console.error("[leave link setup]", e instanceof Error ? e.message : e); return serverError(); }
}
