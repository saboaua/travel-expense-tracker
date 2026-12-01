"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** Copies a value (a MAC address, a portal link) and says so for a moment. */
export function CopyButton({ value, label, testId }: { value: string; label: string; testId?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); } catch {
      // No clipboard permission: select the text through a temporary field so the person can still copy by hand
      const t = document.createElement("textarea"); t.value = value; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch { /* nothing more to do */ } t.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1800);
  };
  return (
    <button type="button" onClick={copy} aria-label={`Copy ${label}`} data-testid={testId} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      {done ? <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}{done ? "Copied" : "Copy"}
    </button>
  );
}
