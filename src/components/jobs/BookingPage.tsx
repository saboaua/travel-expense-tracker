"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarX, ChevronLeft, ChevronRight, MapPin, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { ToggleChip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { BusinessMark } from "@/components/jobs/BusinessMark";
import { dayText, monthCells, monthTitle, publicMessage, validateRequest, type PublicInfo, type PublicSlot } from "@/lib/jobs/booking";

const pad = (n: number) => String(n).padStart(2, "0");
const ymOf = (d: string) => ({ y: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)) - 1 });
const monthBounds = (y: number, m: number) => ({ first: `${y}-${pad(m + 1)}-01`, last: `${y}-${pad(m + 1)}-${pad(new Date(Date.UTC(y, m + 1, 0)).getUTCDate())}` });
const addDays = (d: string, n: number) => new Date(new Date(`${d}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

/** The public booking page: pick what you need, a day that is open and a time, tell the business who you are. The business confirms afterwards. */
export function BookingPage({ slug }: { slug: string }) {
  const router = useRouter();
  const [info, setInfo] = useState<PublicInfo | null>(null);
  const [state, setState] = useState<"loading" | "gone" | "ready">("loading");
  const [kind, setKind] = useState("");
  const [cursor, setCursor] = useState<{ y: number; m: number } | null>(null);
  const [slots, setSlots] = useState<PublicSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "", notes: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void fetch(`/api/book/${slug}`).then(async (r) => {
      if (!live) return;
      if (!r.ok) return setState("gone");
      const i = (await r.json()) as PublicInfo;
      setInfo(i); setCursor(ymOf(i.today)); if (i.types.length === 1) setKind(i.types[0].id); setState("ready");
    }).catch(() => live && setState("gone"));
    return () => { live = false; };
  }, [slug]);

  useEffect(() => {
    if (!info || !cursor) return;
    let live = true;
    const { first, last } = monthBounds(cursor.y, cursor.m);
    const from = first < info.today ? info.today : first;
    if (last < from) { setSlots([]); return; }
    setLoadingSlots(true);
    void fetch(`/api/book/${slug}/slots?from=${from}&to=${last}`).then(async (r) => { if (live) setSlots(r.ok ? ((await r.json()) as { slots: PublicSlot[] }).slots : []); })
      .catch(() => live && setSlots([])).finally(() => live && setLoadingSlots(false));
    return () => { live = false; };
  }, [info, cursor, slug]);

  const openDays = useMemo(() => new Set(slots.map((s) => s.d)), [slots]);
  const times = useMemo(() => slots.filter((s) => s.d === day).map((s) => s.t), [slots, day]);
  if (state === "loading") return <div className="mx-auto max-w-lg p-4"><div className="h-64 animate-pulse rounded-2xl bg-muted" role="status" aria-label="Loading" /></div>;
  if (state === "gone" || !info || !cursor) return <div className="mx-auto max-w-lg p-4"><EmptyState icon={CalendarX} tone="documents" title="This booking page is not available">The link may have changed. Ask the business for a new one.</EmptyState></div>;

  const lastMonth = ymOf(addDays(info.today, info.horizon_days));
  const thisMonth = ymOf(info.today);
  const atStart = cursor.y === thisMonth.y && cursor.m === thisMonth.m;
  const atEnd = cursor.y === lastMonth.y && cursor.m === lastMonth.m;
  const step = (n: number) => { const d = new Date(Date.UTC(cursor.y, cursor.m + n, 1)); setCursor({ y: d.getUTCFullYear(), m: d.getUTCMonth() }); setDay(""); setTime(""); };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  const cur = cursor;
  async function send() {
    const v = { name: f.name, phone: f.phone, email: f.email, address: f.address, notes: f.notes, kind, day, time };
    const bad = validateRequest(v);
    if (bad) return setError(bad);
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/book/${slug}/request`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...v, website: f.website }) });
      const j = (await r.json().catch(() => ({}))) as { token?: string; error?: string; code?: string };
      if (r.ok && j.token) return router.push(`/book/t/${j.token}`);
      setError(j.error ?? publicMessage(j.code));
      if (j.code === "slot_taken") { setTime(""); setCursor({ y: cur.y, m: cur.m }); }
    } catch { setError("Check your connection and try again."); }
    setBusy(false);
  }

  return (
    <main className="mx-auto max-w-lg space-y-5 p-4 pb-10">
      <header className="flex items-center gap-3">
        <BusinessMark name={info.name} logo={info.logo} />
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold">{info.name}</h1>
          <p className="text-sm text-muted-foreground">Book a visit</p>
        </div>
      </header>
      {info.intro && <p className="text-sm">{info.intro}</p>}
      {(info.phone || info.address) && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {info.phone && <span className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" aria-hidden />{info.phone}</span>}
          {info.address && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden />{info.address}</span>}
        </p>
      )}

      {info.types.length > 1 && (
        <section aria-label="What do you need" className="space-y-2">
          <h2 className="text-sm font-semibold">What do you need?</h2>
          <div className="flex flex-wrap gap-2">{info.types.map((t) => <ToggleChip key={t.id} on={kind === t.id} onClick={() => setKind(t.id)}>{t.label}</ToggleChip>)}</div>
        </section>
      )}

      <section aria-label="Choose a day" className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Choose a day</h2>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="icon" aria-label="Previous month" disabled={atStart} onClick={() => step(-1)}><ChevronLeft className="h-4 w-4" /></Button>
            <span className="min-w-32 text-center text-sm font-medium" aria-live="polite">{monthTitle(cursor.y, cursor.m)}</span>
            <Button type="button" variant="ghost" size="icon" aria-label="Next month" disabled={atEnd} onClick={() => step(1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground" aria-hidden>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d}>{d}</span>)}</div>
        <div className={loadingSlots ? "grid grid-cols-7 gap-1 opacity-60" : "grid grid-cols-7 gap-1"}>
          {monthCells(cursor.y, cursor.m).map((d, i) => d === null ? <span key={`b${i}`} /> : (
            <Button key={d} type="button" variant={day === d ? "default" : openDays.has(d) ? "tint" : "ghost"} disabled={!openDays.has(d)} aria-label={dayText(d)} aria-pressed={day === d} className="h-11 w-full px-0" onClick={() => { setDay(d); setTime(""); }}>
              {Number(d.slice(8))}
            </Button>
          ))}
        </div>
        {!loadingSlots && openDays.size === 0 && <p className="text-sm text-muted-foreground">No open days this month. Try the next month, or call the business.</p>}
      </section>

      {day && (
        <section aria-label="Choose a time" className="space-y-2">
          <h2 className="text-sm font-semibold">{dayText(day)}</h2>
          <div className="flex flex-wrap gap-2">{times.map((t) => <ToggleChip key={t} on={time === t} onClick={() => setTime(t)}>{t}</ToggleChip>)}</div>
        </section>
      )}

      {day && time && (
        <section aria-label="Your details" className="space-y-3">
          <h2 className="text-sm font-semibold">Your details</h2>
          <Input aria-label="Your name" placeholder="Your name" autoComplete="name" value={f.name} onChange={set("name")} maxLength={120} />
          <Input aria-label="Phone number" placeholder="Phone number" type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} maxLength={30} />
          <Input aria-label="Email (optional)" placeholder="Email (optional)" type="email" autoComplete="email" value={f.email} onChange={set("email")} maxLength={160} />
          <Input aria-label="Address of the visit" placeholder="Address of the visit" autoComplete="street-address" value={f.address} onChange={set("address")} maxLength={200} />
          <Textarea aria-label="Anything we should know (optional)" placeholder="Anything we should know (optional)" value={f.notes} onChange={set("notes")} maxLength={500} />
          {/* A field only a script fills in */}
          <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} /></label></div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="button" size="xl" className="w-full" disabled={busy} onClick={() => void send()}>{busy ? "Sending..." : "Request this time"}</Button>
          <p className="text-center text-xs text-muted-foreground">Nothing is booked until {info.name} confirms it.</p>
        </section>
      )}
    </main>
  );
}
