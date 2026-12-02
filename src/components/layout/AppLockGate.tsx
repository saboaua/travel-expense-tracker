"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Delete, Lock } from "lucide-react";
import {
  AWAY_KEY, LOCK_EVENT, MAX_FAILS, OPEN_KEY, lockoutSeconds, pinMatches, readFails, readLock, shouldLock, writeFails,
  type LockSetting,
} from "@/lib/app-lock";
import { signOutEverywhereHere } from "@/lib/sign-out";

/** Covers the app with a PIN screen when the app lock is on and the app was just opened or left for a while. */
export function AppLockGate({ children }: { children: React.ReactNode }) {
  const [setting, setSetting] = useState<LockSetting | null>(null);
  const [locked, setLocked] = useState(false);

  const sync = useCallback(() => {
    const s = readLock();
    setSetting(s);
    let open = true;
    try { open = window.sessionStorage.getItem(OPEN_KEY) === "1"; } catch { /* storage blocked: stay unlocked */ }
    setLocked(!!s && !open);
  }, []);

  useLayoutEffect(() => { sync(); }, [sync]);
  useEffect(() => {
    const away = () => { try { window.sessionStorage.setItem(AWAY_KEY, String(Date.now())); } catch { /* storage blocked */ } };
    const back = () => {
      const s = readLock();
      if (!s) return;
      let gone: number | null = null;
      try { const v = window.sessionStorage.getItem(AWAY_KEY); gone = v ? Date.now() - Number(v) : null; window.sessionStorage.removeItem(AWAY_KEY); } catch { /* storage blocked */ }
      if (shouldLock(gone, s.after)) { try { window.sessionStorage.removeItem(OPEN_KEY); } catch { /* storage blocked */ } setLocked(true); }
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? away() : back());
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", away);
    window.addEventListener(LOCK_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("pagehide", away); window.removeEventListener(LOCK_EVENT, sync); window.removeEventListener("storage", sync); };
  }, [sync]);

  const unlock = () => { try { window.sessionStorage.setItem(OPEN_KEY, "1"); } catch { /* storage blocked */ } setLocked(false); };

  return (
    <>
      <div className="contents" {...(locked ? { inert: true, "aria-hidden": true } : {})}>{children}</div>
      {locked && setting && <LockScreen setting={setting} onUnlock={unlock} />}
    </>
  );
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

function LockScreen({ setting, onUnlock }: { setting: LockSetting; onUnlock: () => void }) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState("");
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const pinRef = useRef(pin);
  pinRef.current = pin;

  // the wait after wrong tries counts down, and survives a reload
  useEffect(() => {
    const tick = () => { const f = readFails(); setWait(Math.max(0, Math.ceil((f.until - Date.now()) / 1000))); };
    tick();
    const t = window.setInterval(tick, 500);
    return () => window.clearInterval(t);
  }, []);

  const leave = useCallback(async () => {
    await signOutEverywhereHere();
    router.push("/login");
    router.refresh();
  }, [router]);

  const submit = useCallback(async (value: string) => {
    setBusy(true);
    const ok = await pinMatches(setting, value);
    if (ok) { writeFails({ count: 0, until: 0 }); setBusy(false); onUnlock(); return; }
    const f = readFails();
    const count = f.count + 1;
    if (count >= MAX_FAILS) { setMsg("Too many wrong PINs. Signing you out."); await leave(); return; }
    const secs = lockoutSeconds(count);
    writeFails({ count, until: secs ? Date.now() + secs * 1000 : 0 });
    setPin("");
    setBusy(false);
    setMsg(secs ? "That PIN is not right." : `That PIN is not right. ${MAX_FAILS - count} tries left.`);
  }, [setting, onUnlock, leave]);

  const press = useCallback((d: string) => {
    if (busy || wait > 0) return;
    setMsg("");
    const next = (pinRef.current + d).slice(0, setting.len);
    setPin(next);
    if (next.length === setting.len) void submit(next);
  }, [busy, wait, setting.len, submit]);
  const back = useCallback(() => { if (!busy) setPin((p) => p.slice(0, -1)); }, [busy]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press, back]);

  const key = "flex h-14 w-16 items-center justify-center rounded-2xl bg-muted text-xl font-semibold transition-colors hover:bg-muted/70 active:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";
  return (
    <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-background px-6" role="dialog" aria-modal="true" aria-label="Enter your PIN" data-testid="lock-screen">
      <Lock className="h-7 w-7 text-primary" aria-hidden="true" />
      <h1 className="mt-3 text-xl font-semibold">Enter your PIN</h1>
      <div className="my-5 flex gap-3" aria-label={`${pin.length} of ${setting.len} digits`} role="img" data-testid="lock-dots">
        {Array.from({ length: setting.len }, (_, i) => <span key={i} className={`h-3.5 w-3.5 rounded-full ${i < pin.length ? "bg-primary" : "border-2 border-muted-foreground/40"}`} />)}
      </div>
      <p role="alert" className="mb-3 min-h-10 max-w-xs text-center text-sm text-red-700 dark:text-red-300" data-testid="lock-message">
        {wait > 0 ? `${msg ? `${msg} ` : ""}Try again in ${wait} second${wait === 1 ? "" : "s"}.` : msg}
      </p>
      <div className="grid grid-cols-3 gap-3" data-testid="lock-keys">
        {KEYS.map((k) => <button key={k} type="button" className={key} disabled={busy || wait > 0} onClick={() => press(k)} data-testid={`lock-key-${k}`}>{k}</button>)}
        <span />
        <button type="button" className={key} disabled={busy || wait > 0} onClick={() => press("0")} data-testid="lock-key-0">0</button>
        <button type="button" className="flex h-14 w-16 items-center justify-center rounded-2xl text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" aria-label="Delete" onClick={back}><Delete className="h-5 w-5" aria-hidden="true" /></button>
      </div>
      <button type="button" onClick={() => void leave()} className="mt-8 min-h-11 px-3 text-sm font-semibold text-primary" data-testid="lock-signout">Forgot your PIN? Sign out</button>
    </div>
  );
}
