import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { resolveMx } from "node:dns/promises";
import { inboundAddress, inboundHost, inboundProblem } from "@/lib/personal/bill-email";

export const dynamic = "force-dynamic";

const newToken = () => randomBytes(16).toString("hex");
const configured = () => Boolean(process.env.INBOUND_EMAIL_BASE && process.env.INBOUND_EMAIL_SECRET);

const mxCache = new Map<string, { ok: boolean; at: number }>();
/** Whether the address's domain really receives mail. A failed lookup is cached for 10 minutes so the page stays quick. */
async function hasMailRoute(host: string): Promise<boolean> {
  if (process.env.INBOUND_EMAIL_MX_CHECK === "off") return true;
  const hit = mxCache.get(host);
  if (hit && Date.now() - hit.at < 600000) return hit.ok;
  const ok = await Promise.race([resolveMx(host).then((r) => r.length > 0).catch(() => false), new Promise<boolean>((res) => setTimeout(() => res(false), 3000))]);
  mxCache.set(host, { ok, at: Date.now() });
  return ok;
}

/** Why the forward-by-hand address is not shown, or null when it can be. */
async function addressIssue(): Promise<string | null> {
  const base = process.env.INBOUND_EMAIL_BASE;
  const p = inboundProblem(base);
  if (p) return p;
  return (await hasMailRoute(inboundHost(base))) ? null : "no_mail_route";
}

async function current(regenerate: boolean) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const found = await supabase.from("bill_email_addresses").select("token").eq("user_id", user.id).maybeSingle();
  if (found.error) return NextResponse.json({ setup: /relation|schema cache|does not exist/i.test(found.error.message) ? "migration" : "error" });
  let token = (found.data as { token: string } | null)?.token ?? null;
  if (!token || regenerate) {
    token = newToken();
    const { error } = await supabase.from("bill_email_addresses").upsert({ user_id: user.id, token }, { onConflict: "user_id" });
    if (error) return NextResponse.json({ setup: "error" });
  }
  const issue = await addressIssue();
  if (issue) console.warn(`[bill-email] The forwarding address is hidden (${issue}). Check INBOUND_EMAIL_BASE and the domain's mail (MX) record.`);
  return NextResponse.json({ address: issue ? null : inboundAddress(process.env.INBOUND_EMAIL_BASE, token), addressIssue: issue, configured: configured(), key: token }, { headers: { "Cache-Control": "no-store" } });
}

/** Your private forwarding address (made the first time you ask). */
export async function GET() { return current(false); }
/** A new address: the old one stops working. */
export async function POST() { return current(true); }
