import { NextResponse } from "next/server";
import { requireAdminService, isMissingTable } from "@/lib/admin-roles-api";
import { logAudit } from "@/lib/audit";
import { loadSettings } from "@/lib/receipt-batch-db";
import { RECEIPT_BUCKET, nextReadingDay } from "@/lib/receipt-schedule";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SETUP = "Run supabase/migration_receipt_batches.sql first.";
const count = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => { const r = await q; if (r.error) throw new Error(r.error.message); return r.count ?? 0; };

/** Batch reading status for the admin page: the settings, the run in progress, what is waiting and what needs a look. */
export async function GET() {
  const g = await requireAdminService();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const db = g.admin;
  try {
    const settings = await loadSettings(db);
    const up = () => db.from("receipt_uploads").select("id", { count: "exact", head: true });
    const [waiting, reading, ready, failedN, stored] = await Promise.all([
      count(up().eq("status", "uploaded")), count(up().eq("status", "reading")), count(up().eq("status", "ready")), count(up().eq("status", "failed")),
      count(up().not("path", "is", null)),
    ]);
    const runs = await db.from("receipt_runs").select("id, started_at, finished_at, status, trigger, total, read, failed, prices, lock_until").order("started_at", { ascending: false }).limit(10);
    if (runs.error) throw new Error(runs.error.message);
    const attention = await db.from("receipt_uploads").select("id, store, error, attempts, created_at").eq("status", "failed").order("created_at", { ascending: false }).limit(50);
    if (attention.error) throw new Error(attention.error.message);
    const running = (runs.data ?? []).find((r) => r.status === "running") ?? null;
    return NextResponse.json({
      settings, waiting, reading, ready, failed: failedN, stored,
      next_day: nextReadingDay(settings.last_run_at, settings.interval_days, new Date()),
      running, runs: runs.data ?? [], attention: attention.data ?? [],
    });
  } catch (e) {
    const m = e instanceof Error ? e.message : "Failed";
    return NextResponse.json({ error: isMissingTable(m) ? SETUP : m }, { status: isMissingTable(m) ? 503 : 500 });
  }
}

const clampInt = (v: unknown, lo: number, hi: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };

/** Admin actions: start, continue, pause, resume, interval, caps, retry, reject. */
export async function POST(req: Request) {
  const g = await requireAdminService();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const db = g.admin;
  const body = (await req.json().catch(() => ({}))) as { action?: string; days?: number; id?: string; per_batch?: number; per_day?: number; keep_days?: number };
  const audit = (action: string, details?: Record<string, unknown>) => logAudit({ actorId: g.me.id, actorEmail: g.me.email, action, entityType: "receipt_batch", details }).catch(() => {});
  const set = async (patch: Record<string, unknown>) => { const r = await db.from("receipt_batch_settings").update(patch).eq("id", 1); if (r.error) throw new Error(r.error.message); };
  // wakes the worker now; it runs on its own after that
  const kick = (origin: string) => { if (process.env.CRON_SECRET) void fetch(`${origin}/api/cron/receipt-batch`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }).catch(() => {}); };
  try {
    switch (body.action) {
      case "start": {
        await set({ run_requested: true, paused: false });
        kick(new URL(req.url).origin);
        await audit("receipt_batch_start");
        return NextResponse.json({ ok: true });
      }
      case "continue": { // a run whose worker stopped: wake it again
        kick(new URL(req.url).origin);
        return NextResponse.json({ ok: true });
      }
      case "pause": await set({ paused: true }); await audit("receipt_batch_pause"); return NextResponse.json({ ok: true });
      case "resume": await set({ paused: false }); await audit("receipt_batch_resume"); return NextResponse.json({ ok: true });
      case "interval": {
        const d = clampInt(body.days, 2, 4);
        if (d == null) return NextResponse.json({ error: "Choose 2, 3 or 4 days." }, { status: 400 });
        await set({ interval_days: d }); await audit("receipt_batch_interval", { days: d });
        return NextResponse.json({ ok: true });
      }
      case "caps": {
        const patch: Record<string, number> = {};
        const pb = clampInt(body.per_batch, 1, 100), pd = clampInt(body.per_day, 1, 200), kd = clampInt(body.keep_days, 3, 30);
        if (body.per_batch != null) { if (pb == null) return NextResponse.json({ error: "Invalid batch size." }, { status: 400 }); patch.per_batch = pb; }
        if (body.per_day != null) { if (pd == null) return NextResponse.json({ error: "Invalid daily limit." }, { status: 400 }); patch.per_day = pd; }
        if (body.keep_days != null) { if (kd == null) return NextResponse.json({ error: "Invalid keep days." }, { status: 400 }); patch.keep_days = kd; }
        if (!Object.keys(patch).length) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
        await set(patch); await audit("receipt_batch_caps", patch);
        return NextResponse.json({ ok: true });
      }
      case "retry": {
        if (!body.id) return NextResponse.json({ error: "Missing id." }, { status: 400 });
        const r = await db.from("receipt_uploads").update({ status: "uploaded", attempts: 0, next_try_at: null, error: null }).eq("id", body.id).eq("status", "failed").not("path", "is", null);
        if (r.error) throw new Error(r.error.message);
        return NextResponse.json({ ok: true });
      }
      case "reject": {
        if (!body.id) return NextResponse.json({ error: "Missing id." }, { status: 400 });
        const row = await db.from("receipt_uploads").select("path").eq("id", body.id).eq("status", "failed").maybeSingle();
        if (row.error) throw new Error(row.error.message);
        if (!row.data) return NextResponse.json({ error: "That receipt is no longer waiting." }, { status: 404 });
        if (row.data.path) await db.storage.from(RECEIPT_BUCKET).remove([row.data.path]);
        const r = await db.from("receipt_uploads").update({ status: "rejected", path: null, rows: null, decided_at: new Date().toISOString(), decided_by: g.me.id }).eq("id", body.id);
        if (r.error) throw new Error(r.error.message);
        await audit("receipt_reject", { id: body.id });
        return NextResponse.json({ ok: true });
      }
      default: return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (e) {
    const m = e instanceof Error ? e.message : "Failed";
    return NextResponse.json({ error: isMissingTable(m) ? SETUP : m }, { status: isMissingTable(m) ? 503 : 500 });
  }
}
