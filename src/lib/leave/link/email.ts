import { escapeHtml } from "@/lib/telegram-notify";

export type DecisionMail = { approved: boolean; org: string; firstName: string | null; dates: string; days: number; by: string | null; note: string | null; url: string; app: string };

const daysText = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} working ${n === 1 ? "day" : "days"}`;

/** The shared look of the emails to a link person: company, title, greeting, a table of facts and the button to their page. */
function pageEmail(m: { org: string; url: string }, title: string, hi: string, rows: [string, string][]): { text: string; html: string } {
  const text = [m.org, title, "", hi, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", `Open my page: ${m.url}`, "Open this on your phone. You will be asked for your 6-digit code.", "Please do not forward this email.", `Sent for ${m.org}`].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px"><p style="color:#64748b;margin:0">${escapeHtml(m.org)}</p><h2 style="margin:4px 0 12px">${escapeHtml(title)}</h2><p>${escapeHtml(hi)}</p>`
    + `<table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#64748b">${escapeHtml(k)}</td><td style="padding:4px 0"><b>${escapeHtml(v)}</b></td></tr>`).join("")}</table>`
    + `<p><a href="${escapeHtml(m.url).replace(/"/g, "&quot;")}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Open my page</a></p>`
    + `<p style="color:#64748b;font-size:13px">Open this on your phone. You will be asked for your 6-digit code.<br>Please do not forward this email.</p><p style="color:#94a3b8;font-size:12px">Sent for ${escapeHtml(m.org)}</p></div>`;
  return { text, html };
}

/** The plain email a link person gets when their time off is answered. It goes to them about their own request, so the dates are in it. */
export function decisionEmail(m: DecisionMail): { subject: string; text: string; html: string } {
  const title = m.approved ? "Your time off was approved" : "Your time off was declined";
  const subject = m.approved ? "Your time off was approved" : "About your time off request";
  const hi = `Hi${m.firstName ? ` ${m.firstName}` : ""}, ${m.approved ? "good news." : "we looked at your request and could not approve it this time."}`;
  const rows: [string, string][] = [["Status", m.approved ? "Approved" : "Declined"], ["Dates", m.dates], ["Days", daysText(m.days)]];
  if (m.by) rows.push(["Answered by", m.by]);
  if (m.note) rows.push([m.by ? `Note from ${m.by}` : "Note", m.note]);
  return { subject, ...pageEmail(m, title, hi, rows) };
}

export type RetractMail = { org: string; firstName: string | null; dates: string; days: number; by: string | null; url: string; app: string };

/** The email a link person gets when HR or the owner retracted their approved time off. The days are back on their balance. */
export function retractEmail(m: RetractMail): { subject: string; text: string; html: string } {
  const hi = `Hi${m.firstName ? ` ${m.firstName}` : ""}, ${m.by ?? "HR"} retracted your approved time off. The days are back on your balance.`;
  const rows: [string, string][] = [["Status", "Retracted"], ["Dates", m.dates], ["Days given back", daysText(m.days)]];
  if (m.by) rows.push(["Retracted by", m.by]);
  return { subject: "Your approved time off was retracted", ...pageEmail(m, "Your approved time off was retracted", hi, rows) };
}

/** The email a person gets with their private link (Send link, Email it). */
export function linkEmail(org: string, firstName: string | null, url: string, app: string): { subject: string; text: string; html: string } {
  const subject = `${org}: your private page for time off`;
  const text = `Hi${firstName ? ` ${firstName}` : ""}, ${org} set up a private page for you in ${app} to ask for vacation and report sick.\n\nOpen your page: ${url}\n\nThe first time you will set up a code app. Please do not forward this email: it contains your private link.`;
  const html = `<p>Hi${firstName ? ` ${escapeHtml(firstName)}` : ""}, <b>${escapeHtml(org)}</b> set up a private page for you in ${escapeHtml(app)} to ask for vacation and report sick.</p><p><a href="${escapeHtml(url).replace(/"/g, "&quot;")}">Open your page</a></p><p style="color:#64748b;font-size:13px">The first time you will set up a code app. Please do not forward this email: it contains your private link.</p>`;
  return { subject, text, html };
}
