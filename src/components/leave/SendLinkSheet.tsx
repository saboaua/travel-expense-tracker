"use client";

import { useState } from "react";
import { Check, Copy, Mail, MessageCircle, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Msg } from "@/components/leave/parts";
import { useCopy } from "@/components/leave/link/useCopy";
import { linkAction } from "@/components/leave/link/api";
import { shortLink, waLink, waMessage } from "@/lib/leave/link-ui";

/** The Send link sheet: the person's private link with Copy, Email it and WhatsApp (a wa.me link with the message ready). */
export function SendLinkSheet({ orgId, memberId, name, firstName, email, org, link, onClose }: { orgId: string; memberId: string; name: string; firstName: string; email: string; org: string; link: string; onClose: () => void }) {
  const { copied, copy } = useCopy();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function mail() {
    setBusy(true); setError(null); setNote(null);
    const r = await linkAction("send", orgId, memberId, true);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.data.emailed === false) setError("Email is not set up, so copy the link or use WhatsApp.");
    else setNote(`Emailed to ${email}.`);
  }
  const whatsapp = () => window.open(waLink(waMessage({ firstName, org, link })), "_blank", "noopener,noreferrer");

  return (
    <BottomSheet title={`Send ${firstName ? `${firstName}'s` : "the"} link`} onClose={onClose} testId="send-link-sheet">
      <p className="-mt-2 mb-3 text-sm text-muted-foreground">{name}&apos;s private page for time off</p>
      <div className="space-y-3">
        <Msg error={error} note={note} testId="send-link" />
        <div className="flex items-center gap-2 rounded-xl border bg-muted/50 p-2 pl-3">
          <span className="min-w-0 flex-1 truncate font-mono text-xs" data-testid="send-link-url">{shortLink(link)}</span>
          <Button variant="outline" size="sm" onClick={() => void copy(link)} data-testid="send-link-copy">{copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}{copied ? "Copied" : "Copy"}</Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={busy} onClick={() => void mail()} data-testid="send-link-email"><Mail className="h-4 w-4" aria-hidden="true" />Email it</Button>
          <Button variant="outline" className="border-green-600/40 text-green-800 dark:text-green-300" onClick={whatsapp} data-testid="send-link-wa"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp</Button>
        </div>
        <p className="text-xs text-muted-foreground">Email goes to {email}. WhatsApp opens with the message ready.</p>
        <div className="flex gap-2.5 rounded-xl bg-muted p-3 text-xs leading-relaxed text-muted-foreground"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" /><div><b className="text-foreground">Anyone with this link still needs {firstName ? `${firstName}'s` : "the person's"} code app.</b><br />If it is forwarded by mistake, nobody can file requests in their name. Lost track of who has it? Use Replace link and the old one stops working.</div></div>
      </div>
    </BottomSheet>
  );
}

/** Reset code / Replace link confirmation: what happens, in short lines, then the action and Cancel. */
export function LinkConfirmSheet({ title, subtitle, intro, bullets, confirmLabel, destructive, busy, onConfirm, onClose }: { title: string; subtitle: string; intro: React.ReactNode; bullets: string[]; confirmLabel: string; destructive?: boolean; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <BottomSheet title={title} onClose={onClose} testId="link-confirm-sheet">
      <p className="-mt-2 mb-3 text-sm text-muted-foreground">{subtitle}</p>
      <p className="mb-3 text-sm">{intro}</p>
      <ul className="mb-4 space-y-2 rounded-xl bg-muted p-3 text-xs text-muted-foreground">{bullets.map((b) => <li key={b} className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />{b}</li>)}</ul>
      <div className="grid gap-2"><Button size="xl" variant={destructive ? "destructive" : "default"} disabled={busy} onClick={onConfirm} data-testid="link-confirm-go">{confirmLabel}</Button><Button variant="outline" onClick={onClose}>Cancel</Button></div>
    </BottomSheet>
  );
}
