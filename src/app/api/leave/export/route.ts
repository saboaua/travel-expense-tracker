import { NextResponse } from "next/server";
import { getBrand } from "@/lib/brand-icon";
import { buildLeavePdf, buildLeaveXlsx, type LeaveExport } from "@/lib/leave/export";
import { dbError, leaveError, withLeaveUser } from "@/lib/leave/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const safe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "business";

/** Downloads one year as Excel or PDF. The database allows it only for the owner, HR and people with Can export, and only when the business has export. */
export async function POST(request: Request) {
  return withLeaveUser(request, "export", 30, async ({ supabase }) => {
    const b = (await request.json().catch(() => null)) as { orgId?: unknown; year?: unknown; format?: unknown } | null;
    if (!b || typeof b.orgId !== "string" || !/^[0-9a-f-]{36}$/i.test(b.orgId) || typeof b.year !== "number" || !Number.isInteger(b.year) || (b.format !== "xlsx" && b.format !== "pdf")) return leaveError("bad_dates");
    const r = await supabase.rpc("leave_export", { p_org: b.orgId, p_year: b.year });
    if (r.error) return dbError(r.error.message);
    const data = r.data as LeaveExport;
    const app = (await getBrand().then((x) => x.appName, () => null)) || "the app";
    const name = `${safe(data.org)}-leave-${data.year}`;
    const body = b.format === "xlsx" ? await buildLeaveXlsx(data, app) : await buildLeavePdf(data, app);
    return new NextResponse(new Uint8Array(body), { headers: {
      "Content-Type": b.format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
      "Content-Disposition": `attachment; filename="${name}.${b.format}"`, "Cache-Control": "no-store" } });
  });
}
