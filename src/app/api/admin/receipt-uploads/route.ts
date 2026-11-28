import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { requireAdminService, isMissingTable } from "@/lib/admin-roles-api";
import { logAudit } from "@/lib/audit";
import { localDay } from "@/lib/receipt-schedule";
import { approveReceipt, readyWithFlags, SETUP } from "@/lib/receipt-review";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Receipts waiting for review, with flags. `?export=1` downloads the clean ones as an Excel file in the community import template format. */
export async function GET(req: Request) {
  const g = await requireAdminService();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  try {
    const list = await readyWithFlags(g.admin);
    if (new URL(req.url).searchParams.get("export")) {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Prices");
      ws.columns = [{ header: "Store", width: 28 }, { header: "Product", width: 46 }, { header: "Price", width: 12 }, { header: "Currency", width: 12 }, { header: "Unit", width: 10 }];
      ws.getRow(1).font = { bold: true };
      for (const u of list.filter((x) => x.flags.clean)) for (const r of u.rows) ws.addRow([u.store, r.product, r.price, u.currency, r.unit]);
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      return new NextResponse(buf, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="receipts-${localDay(new Date())}.xlsx"` } });
    }
    return NextResponse.json({ receipts: list.map((u) => ({ id: u.id, store: u.store, currency: u.currency, price_count: u.price_count, created_at: u.created_at, flags: u.flags })) });
  } catch (e) {
    const m = e instanceof Error ? e.message : "Failed";
    return NextResponse.json({ error: isMissingTable(m) ? SETUP : m }, { status: isMissingTable(m) ? 503 : 500 });
  }
}

/** `{ action: "approve-clean" }` approves every receipt that needs no look. */
export async function POST(req: Request) {
  const g = await requireAdminService();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  if (body.action !== "approve-clean") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  try {
    const clean = (await readyWithFlags(g.admin)).filter((u) => u.flags.clean);
    let receipts = 0, prices = 0, skipped = 0;
    const started = Date.now();
    for (const u of clean) {
      if (Date.now() - started > 45000) break; // the rest on the next press
      const r = await approveReceipt(g.admin, u.id, g.me.id);
      if (r.ok) { receipts++; prices += r.added; } else skipped++;
    }
    await logAudit({ actorId: g.me.id, actorEmail: g.me.email, action: "receipt_approve_clean", entityType: "receipt_batch", details: { receipts, prices } }).catch(() => {});
    return NextResponse.json({ ok: true, receipts, prices, skipped, remaining: clean.length - receipts - skipped });
  } catch (e) {
    const m = e instanceof Error ? e.message : "Failed";
    return NextResponse.json({ error: isMissingTable(m) ? SETUP : m }, { status: isMissingTable(m) ? 503 : 500 });
  }
}
