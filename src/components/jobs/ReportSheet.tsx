"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, Mail, MessageCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Msg } from "@/components/leave/parts";
import { telegramShareLink, whatsappShare } from "@/lib/jobs/report";

type Made = { url: string; text: string; phone: string | null; email: string | null };
const call = async (jobId: string, channel: "link" | "email") => {
  const r = await fetch("/api/jobs/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, channel }) });
  const d = (await r.json().catch(() => ({}))) as Partial<Made> & { error?: string; sent?: boolean };
  return r.ok ? { ok: true as const, d: d as Made & { sent: boolean } } : { ok: false as const, error: d.error ?? "That did not work. Try again." };
};

/** Send the client their service report: by email, WhatsApp, Telegram, or copy the link. Opens after a job is finished and from any finished job. */
export function ReportSheet({ jobId, clientName, autoEmail, onClose }: { jobId: string; clientName: string; autoEmail: boolean; onClose: () => void }) {
  const [made, setMade] = useState<Made | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const r = await call(jobId, "link");
      if (!r.ok) return setError(r.error);
      setMade(r.d);
      if (autoEmail && r.d.email) {
        const e = await call(jobId, "email");
        if (e.ok) setNote(`Emailed to ${clientName}.`); else setError(e.error);
      }
    })();
  }, [jobId, autoEmail, clientName]);

  async function email() {
    setBusy(true); setError(null); setNote(null);
    const r = await call(jobId, "email");
    setBusy(false);
    if (r.ok) setNote(`Emailed to ${clientName}.`); else setError(r.error);
  }
  async function copy() {
    if (!made) return;
    try { await navigator.clipboard.writeText(made.url); setNote("Link copied."); setError(null); } catch { setError("Could not copy. Open the report and copy the address."); }
  }
  const open = (u: string) => window.open(u, "_blank", "noopener");
  return (
    <BottomSheet title="Send the report" onClose={onClose} testId="report-sheet">
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">{clientName} gets a page with your logo, what was done, the readings and the photos.</p>
        <Msg error={error} note={note} testId="report" />
        {!made && !error && <div className="h-24 animate-pulse rounded-xl bg-muted" role="status" aria-label="Loading" />}
        {made && (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="button" variant="outline" className="h-12 justify-start gap-2" disabled={busy || !made.email} onClick={() => void email()} data-testid="report-email"><Mail className="h-4 w-4" aria-hidden="true" />{made.email ? "Email it" : "Email (no address)"}</Button>
            <Button type="button" variant="outline" className="h-12 justify-start gap-2" onClick={() => open(whatsappShare(made.phone, made.text))} data-testid="report-whatsapp"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp</Button>
            <Button type="button" variant="outline" className="h-12 justify-start gap-2" onClick={() => open(telegramShareLink(made.url, made.text))} data-testid="report-telegram"><Send className="h-4 w-4" aria-hidden="true" />Telegram</Button>
            <Button type="button" variant="outline" className="h-12 justify-start gap-2" onClick={() => void copy()} data-testid="report-copy"><Copy className="h-4 w-4" aria-hidden="true" />Copy link</Button>
            <Button type="button" variant="ghost" className="h-11 justify-start gap-2 sm:col-span-2" onClick={() => open(made.url)} data-testid="report-open"><ExternalLink className="h-4 w-4" aria-hidden="true" />See what the client sees</Button>
          </div>
        )}
        <Button type="button" className="h-11 w-full" onClick={onClose} data-testid="report-done">Done</Button>
      </div>
    </BottomSheet>
  );
}
