import { NextResponse } from "next/server";
import { isUuid } from "@/lib/uuid";
import { emailConfigured, sendEmail } from "@/lib/email";
import { serviceDb } from "@/lib/service-db";
import { withLeaveUser } from "@/lib/leave/server";
import { reportEmail, reportMessage, reportUrl, type PublicReport } from "@/lib/jobs/report";

export const dynamic = "force-dynamic";

const fail = (error: string, code: string, status = 400) => NextResponse.json({ error, code }, { status, headers: { "Cache-Control": "no-store" } });
const WORDS: Record<string, [string, number]> = {
  plan_feature: ["Service reports are part of Business Pro.", 403],
  job_not_done: ["Finish the job first, then send the report.", 400],
  not_allowed: ["Only the owner, HR, approvers and the person on the job can send the report.", 403],
};

/** Makes the private report link of a finished job and, for email, sends it. The link is the same for email, WhatsApp, Telegram and copying. */
export async function POST(request: Request) {
  return withLeaveUser(request, "report", 120, async ({ supabase }) => {
    const b = (await request.json().catch(() => null)) as { jobId?: unknown; channel?: unknown } | null;
    if (!b || !isUuid(b.jobId)) return fail("Choose a job.", "bad_input");
    const r = await supabase.rpc("jobs_report_link", { p_job: b.jobId });
    if (r.error) {
      const hit = Object.keys(WORDS).find((k) => r.error!.message.includes(k));
      if (hit) return fail(WORDS[hit][0], hit, WORDS[hit][1]);
      return fail("Service reports are not set up yet. Ask the owner to run supabase/migration_jobs_10.sql in the Supabase SQL Editor.", "setup", 500);
    }
    const d = r.data as { token: string; client_name: string; client_email: string | null; client_phone: string | null; business: string; kind: string; trade: string | null; job_date: string };
    const url = reportUrl(new URL(request.url).origin, d.token);
    const text = reportMessage({ client: d.client_name, business: d.business, kind: d.kind, trade: d.trade, date: d.job_date, url });
    const out = { url, text, phone: d.client_phone, email: d.client_email, sent: false };
    if (b.channel !== "email") return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });

    if (!d.client_email) return fail("This client has no email address. Add one in Clients, or use WhatsApp.", "no_email");
    if (!emailConfigured()) return fail("Email sending is not set up on this app. Use WhatsApp, Telegram or copy the link.", "email_off", 503);
    const db = serviceDb();
    const rep = db ? await db.rpc("report_public", { p_token: d.token }) : null;
    if (!rep || rep.error || !rep.data) return fail("The report could not be made.", "error", 500);
    const content = reportEmail(rep.data as PublicReport, url, (rep.data as PublicReport).business.has_logo ? `${new URL(request.url).origin}/api/report/${d.token}/logo` : null);
    const sent = await sendEmail({ to: d.client_email, subject: content.subject, text: content.text, html: content.html });
    if (!sent.ok) return fail(sent.error, "email_failed", 502);
    return NextResponse.json({ ...out, sent: true }, { headers: { "Cache-Control": "no-store" } });
  });
}
