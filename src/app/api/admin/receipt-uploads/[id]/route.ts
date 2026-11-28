import { NextResponse } from "next/server";
import { requireAdminService, isMissingTable } from "@/lib/admin-roles-api";
import { logAudit } from "@/lib/audit";
import { RECEIPT_BUCKET } from "@/lib/receipt-schedule";
import { toImportRows } from "@/lib/receipt-batch";
import { approveReceipt, existingPrices, rejectReceipt, SETUP } from "@/lib/receipt-review";
import { splitFarOff } from "@/lib/personal/price-import";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };
const fail = (e: unknown) => { const m = e instanceof Error ? e.message : "Failed"; return NextResponse.json({ error: isMissingTable(m) ? SETUP : m }, { status: isMissingTable(m) ? 503 : 500 }); };

/** One receipt: its photo (a link that expires in an hour), its shop, currency and price rows, and which rows are far from the usual. */
export async function GET(_req: Request, { params }: Ctx) {
  const g = await requireAdminService();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const { id } = await params;
  try {
    const r = await g.admin.from("receipt_uploads").select("id, store, currency, country, rows, path").eq("id", id).eq("status", "ready").maybeSingle();
    if (r.error) throw new Error(r.error.message);
    if (!r.data) return NextResponse.json({ error: "That receipt is no longer waiting for review." }, { status: 404 });
    const rows = (Array.isArray(r.data.rows) ? r.data.rows : []) as { product: string; price: number; unit: string | null }[];
    const imp = toImportRows({ store: r.data.store, currency: r.data.currency || "AWG", rows }, r.data.country).rows;
    const far = new Set(splitFarOff(imp, await existingPrices(g.admin, imp)).farOff.map((x) => x.product_name));
    const url = r.data.path ? (await g.admin.storage.from(RECEIPT_BUCKET).createSignedUrl(r.data.path, 3600)).data?.signedUrl ?? null : null;
    return NextResponse.json({ id, store: r.data.store, currency: r.data.currency, url, rows: rows.map((x) => ({ ...x, farOff: far.has(x.product) })) });
  } catch (e) { return fail(e); }
}

/** `{ action: "approve", store, currency, rows }` adds the (edited) prices; `{ action: "reject" }` throws the receipt away. The photo is deleted either way. */
export async function POST(req: Request, { params }: Ctx) {
  const g = await requireAdminService();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as { action?: string; store?: string; currency?: string; rows?: { product?: unknown; price?: unknown; unit?: unknown }[] };
  try {
    if (body.action === "reject") {
      if (!(await rejectReceipt(g.admin, id, g.me.id))) return NextResponse.json({ error: "That receipt is no longer waiting." }, { status: 404 });
      await logAudit({ actorId: g.me.id, actorEmail: g.me.email, action: "receipt_reject", entityType: "receipt_upload", entityId: id }).catch(() => {});
      return NextResponse.json({ ok: true });
    }
    if (body.action !== "approve") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    let edit;
    if (body.rows) {
      const rows = body.rows.map((r) => ({ product: String(r.product ?? "").trim().slice(0, 120), price: Number(r.price), unit: r.unit === "kg" || r.unit === "lb" || r.unit === "g" ? r.unit : null })).filter((r) => r.product && Number.isFinite(r.price) && r.price > 0);
      edit = { store: String(body.store ?? "").trim().slice(0, 80), currency: String(body.currency ?? "").trim().toUpperCase().slice(0, 3), rows };
    }
    const r = await approveReceipt(g.admin, id, g.me.id, edit);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    await logAudit({ actorId: g.me.id, actorEmail: g.me.email, action: "receipt_approve", entityType: "receipt_upload", entityId: id, details: { prices: r.added, left_out: r.leftOut } }).catch(() => {});
    return NextResponse.json({ ok: true, added: r.added, leftOut: r.leftOut });
  } catch (e) { return fail(e); }
}
