import { dayText } from "@/lib/jobs/booking";
import { whatsappLink } from "@/lib/jobs/jobs";
import { typeOf } from "@/lib/jobs/trades";

/** The service report a client sees: what was done, the readings, the photos, under the business's name. Pure text builders, shared by the page, the email and the share buttons. */
export type ReportAnswer = { l: string; t: "text" | "number" | "yesno" | "choice" | "photo"; v: unknown };
export type PublicReport = {
  business: { name: string; phone: string | null; email: string | null; address: string | null; trade: string | null; note: string | null; has_logo: boolean };
  client: string; kind: string; job_date: string; started_at: string | null; done_at: string | null; who: string | null; asset: string | null; notes: string | null; answers: ReportAnswer[];
};
export type ReportLine = { label: string; text: string };

/** The answers that are not photos, as "label: value" rows in form order. Yes/no read as words. */
export function reportRows(answers: readonly ReportAnswer[]): ReportLine[] {
  const out: ReportLine[] = [];
  for (const a of answers) {
    if (!a || typeof a !== "object" || a.t === "photo" || typeof a.l !== "string") continue;
    const v = a.v;
    const text = a.t === "yesno" ? (v === true ? "Yes" : v === false ? "No" : "") : Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v);
    if (text.trim()) out.push({ label: a.l, text: text.trim() });
  }
  return out;
}
/** The photo paths of a report, in form order. */
export const reportPhotoPaths = (answers: readonly ReportAnswer[]): string[] => answers.flatMap((a) => (a && a.t === "photo" && Array.isArray(a.v) ? (a.v as unknown[]).filter((x): x is string => typeof x === "string") : []));

export const reportTitle = (r: Pick<PublicReport, "kind" | "business">) => `${typeOf(r.business.trade, r.kind).label} done`;
export const reportUrl = (origin: string, token: string) => `${origin}/report/${token}`;

/** The short message that goes with the link on WhatsApp, Telegram or SMS. */
export function reportMessage(i: { client: string; business: string; kind: string; trade: string | null; date: string; url: string }): string {
  const what = typeOf(i.trade, i.kind).label.toLowerCase();
  return `Hi ${i.client.split(" ")[0] || "there"}, your ${what} on ${dayText(i.date)} is done. Here is what we did, with the readings and photos: ${i.url}\n${i.business}`;
}
export const telegramShareLink = (url: string, text: string) => `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
export const whatsappShare = (phone: string | null | undefined, text: string) => (phone && phone.replace(/\D/g, "").length >= 6 ? whatsappLink(phone, text) : `https://wa.me/?text=${encodeURIComponent(text)}`);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** The email: the business at the top, the findings, a button to the page with the photos, and how to reach the business. */
export function reportEmail(r: PublicReport, url: string, logoUrl: string | null): { subject: string; text: string; html: string } {
  const rows = reportRows(r.answers);
  const what = typeOf(r.business.trade, r.kind).label;
  const when = dayText(r.job_date);
  const contact = [r.business.phone, r.business.email, r.business.address].filter(Boolean) as string[];
  const subject = `${r.business.name}: your ${what.toLowerCase()} is done`;
  const text = [`Hi ${r.client},`, "", `Your ${what.toLowerCase()} on ${when} is done${r.asset ? ` (${r.asset})` : ""}.`, "", ...rows.map((x) => `${x.label}: ${x.text}`), ...(r.notes ? ["", r.notes] : []), "", `See everything, with photos: ${url}`, "", r.business.name, ...contact, ...(r.business.note ? ["", r.business.note] : [])].join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#0f172a">
<table role="presentation" style="width:100%;border-collapse:collapse"><tr>${logoUrl ? `<td style="width:56px;padding:0 12px 0 0"><img src="${esc(logoUrl)}" width="48" height="48" alt="" style="border-radius:8px;display:block"></td>` : ""}<td style="font-size:18px;font-weight:bold">${esc(r.business.name)}</td></tr></table>
<p style="font-size:16px;margin:20px 0 4px">Hi ${esc(r.client)},</p>
<p style="margin:0 0 16px">Your ${esc(what.toLowerCase())} on ${esc(when)} is done${r.asset ? ` (${esc(r.asset)})` : ""}.</p>
${rows.length ? `<table role="presentation" style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px">${rows.map((x) => `<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;width:45%">${esc(x.label)}</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:bold">${esc(x.text)}</td></tr>`).join("")}</table>` : ""}
${r.notes ? `<p style="margin:16px 0">${esc(r.notes)}</p>` : ""}
<p style="margin:20px 0"><a href="${esc(url)}" style="background:#2563eb;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;display:inline-block;font-weight:bold">See photos and details</a></p>
<p style="font-size:13px;color:#64748b;margin:20px 0 0">${contact.map(esc).join(" · ")}</p>
${r.business.note ? `<p style="font-size:13px;margin:8px 0 0">${esc(r.business.note)}</p>` : ""}</div>`;
  return { subject, text, html };
}
