"use client";

import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { AccountCard } from "@/components/profile/AccountCard";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useBrand } from "@/lib/use-brand";
import {
  AFTER_CHOICES, LOCK_EVENT, clearLock, isAfter, isPin, makeLock, pinMatches, readLock, saveLock,
  type LockAfter, type LockSetting, type PinLength,
} from "@/lib/app-lock";
import { Select } from "@/components/ui/select";

const field = "h-12 w-full rounded-xl border bg-background px-3 text-center text-lg tracking-[0.5em] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
type Mode = "idle" | "setup" | "change" | "off";

/** Profile: turn the PIN lock on or off for this device, change the PIN, and choose when it locks. */
export function AppLockCard() {
  const { appName } = useBrand();
  const [setting, setSetting] = useState<LockSetting | null>(null);
  const [mode, setMode] = useState<Mode>("idle");
  const [len, setLen] = useState<PinLength>(4);
  const [current, setCurrent] = useState(""), [pin, setPin] = useState(""), [again, setAgain] = useState("");
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);

  useEffect(() => {
    const read = () => setSetting(readLock());
    read();
    window.addEventListener(LOCK_EVENT, read);
    return () => window.removeEventListener(LOCK_EVENT, read);
  }, []);

  const reset = () => { setMode("idle"); setCurrent(""); setPin(""); setAgain(""); setErr(null); };
  const digits = (v: string, n: number) => v.replace(/\D/g, "").slice(0, n);

  const start = (on: boolean) => { reset(); if (on) { setLen(4); setMode("setup"); } else setMode("off"); };

  const saveNew = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    const n = mode === "change" ? setting!.len : len;
    if (!isPin(pin, n)) return setErr(`Type a ${n}-digit PIN.`);
    if (pin !== again) return setErr("The two PINs are not the same.");
    setBusy(true);
    try {
      if (mode === "change") {
        if (!(await pinMatches(setting!, current))) { setErr("Your current PIN is not right."); return; }
        saveLock(await makeLock(pin, setting!.len, setting!.after));
      } else saveLock(await makeLock(pin, len, 1));
      reset();
    } catch { setErr("This browser cannot keep a PIN. Try the installed app."); } finally { setBusy(false); }
  };

  const turnOff = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    setBusy(true);
    try {
      if (!(await pinMatches(setting!, current))) { setErr("That PIN is not right."); return; }
      clearLock();
      reset();
    } finally { setBusy(false); }
  };

  const setAfter = (v: string) => {
    const n = Number(v);
    if (setting && isAfter(n)) saveLock({ ...setting, after: n as LockAfter });
  };

  return (
    <AccountCard id="app-lock" testId="app-lock-card" icon={Lock} title="App lock" summary="Locks this device only" badge={{ text: setting || mode === "setup" ? "On" : "Off", tone: setting ? "good" : "neutral" }}>
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <b className="block text-base">App lock</b>
          <span className="block text-[13px] text-muted-foreground">Ask for a PIN when you open {appName} on this device.</span>
        </span>
        <Switch checked={!!setting || mode === "setup"} label="App lock" onChange={start} disabled={busy} />
      </div>

      {mode === "setup" && (
        <form onSubmit={saveNew} className="mt-4 space-y-3 border-t pt-4" data-testid="lock-setup">
          <div role="radiogroup" aria-label="PIN length" className="flex gap-2">
            {([4, 6] as const).map((n) => (
              <Button key={n} type="button" variant="outline" role="radio" aria-checked={len === n} onClick={() => { setLen(n); setPin(""); setAgain(""); }} className={`flex-1 rounded-xl font-semibold ${len === n ? "border-primary bg-primary/10 text-primary" : ""}`} data-testid={`lock-len-${n}`}>{n} digits</Button>
            ))}
          </div>
          <div><label htmlFor="lock-pin" className="mb-1 block text-sm font-semibold">Choose a PIN</label><input id="lock-pin" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(digits(e.target.value, len))} className={field} data-testid="lock-pin" /></div>
          <div><label htmlFor="lock-pin2" className="mb-1 block text-sm font-semibold">Type it again</label><input id="lock-pin2" type="password" inputMode="numeric" autoComplete="off" value={again} onChange={(e) => setAgain(digits(e.target.value, len))} className={field} data-testid="lock-pin2" /></div>
          <p className="text-[13px] text-muted-foreground">The PIN stays on this device. If you forget it, sign out and sign in again with your password.</p>
          {err && <Alert>{err}</Alert>}
          <div className="flex gap-2"><Button type="button" variant="outline" className="h-12 flex-1" onClick={reset}>Cancel</Button><Button type="submit" className="h-12 flex-1" disabled={busy} data-testid="lock-save">Turn on</Button></div>
        </form>
      )}

      {setting && mode === "idle" && (
        <div className="mt-4 space-y-3 border-t pt-4 text-sm" data-testid="lock-options">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="lock-after" className="text-muted-foreground">Lock</label>
            <Select id="lock-after" value={setting.after} onChange={(e) => setAfter(e.target.value)} className="w-auto h-11 rounded-xl border bg-background px-3 font-semibold" data-testid="lock-after">
              {AFTER_CHOICES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </Select>
          </div>
          <div className="flex items-center justify-between gap-3"><span className="text-muted-foreground">PIN ({setting.len} digits)</span><Button type="button" variant="ghost" onClick={() => { reset(); setMode("change"); }} className="px-1 font-semibold text-primary" data-testid="lock-change">Change PIN</Button></div>
          <p className="text-[13px] text-muted-foreground">This only locks this device. Set it up on each phone or computer you use.</p>
        </div>
      )}

      {setting && mode === "change" && (
        <form onSubmit={saveNew} className="mt-4 space-y-3 border-t pt-4" data-testid="lock-change-form">
          <div><label htmlFor="lock-cur" className="mb-1 block text-sm font-semibold">Current PIN</label><input id="lock-cur" type="password" inputMode="numeric" autoComplete="off" value={current} onChange={(e) => setCurrent(digits(e.target.value, setting.len))} className={field} data-testid="lock-current" /></div>
          <div><label htmlFor="lock-new" className="mb-1 block text-sm font-semibold">New PIN</label><input id="lock-new" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(digits(e.target.value, setting.len))} className={field} data-testid="lock-pin" /></div>
          <div><label htmlFor="lock-new2" className="mb-1 block text-sm font-semibold">Type it again</label><input id="lock-new2" type="password" inputMode="numeric" autoComplete="off" value={again} onChange={(e) => setAgain(digits(e.target.value, setting.len))} className={field} data-testid="lock-pin2" /></div>
          {err && <Alert>{err}</Alert>}
          <div className="flex gap-2"><Button type="button" variant="outline" className="h-12 flex-1" onClick={reset}>Cancel</Button><Button type="submit" className="h-12 flex-1" disabled={busy} data-testid="lock-save">Save PIN</Button></div>
        </form>
      )}

      {setting && mode === "off" && (
        <form onSubmit={turnOff} className="mt-4 space-y-3 border-t pt-4" data-testid="lock-off-form">
          <div><label htmlFor="lock-off" className="mb-1 block text-sm font-semibold">Type your PIN to turn the lock off</label><input id="lock-off" type="password" inputMode="numeric" autoComplete="off" value={current} onChange={(e) => setCurrent(digits(e.target.value, setting.len))} className={field} data-testid="lock-current" /></div>
          {err && <Alert>{err}</Alert>}
          <div className="flex gap-2"><Button type="button" variant="outline" className="h-12 flex-1" onClick={reset}>Keep it on</Button><Button type="submit" className="h-12 flex-1" disabled={busy} data-testid="lock-off">Turn off</Button></div>
        </form>
      )}
    </AccountCard>
  );
}
