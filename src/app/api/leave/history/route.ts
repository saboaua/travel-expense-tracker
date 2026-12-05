import { NextResponse } from "next/server";
import { buildHistoryTemplate, readHistorySheet } from "@/lib/leave/history-sheet";
import { leaveError, withLeaveUser } from "@/lib/leave/server";
import { todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const ID = /^[0-9a-f-]{36}$/i;

/** ?orgId=… The sheet to fill in, with the people of that business listed. Only people who may use Import get it. */
export async function GET(request: Request) {
  return withLeaveUser(request, "history-sheet", 30, async ({ supabase }) => {
    const orgId = new URL(request.url).searchParams.get("orgId") ?? "";
    if (!ID.test(orgId)) return leaveError("not_found");
    const ok = await supabase.rpc("leave_can_section", { p_org: orgId, p_section: "import" });
    if (ok.error || ok.data !== true) return leaveError("not_allowed", 403);
    const m = await supabase.from("leave_members").select("email").eq("org_id", orgId).neq("status", "removed").neq("role", "view").order("email").limit(500);
    const year = Number(todayISO().slice(0, 4)) - 1;
    const body = await buildHistoryTemplate((m.data ?? []).map((r) => r.email as string), year);
    return new NextResponse(new Uint8Array(body), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="leave-taken-before.xlsx"', "Cache-Control": "no-store" } });
  });
}

/** Multipart: orgId and file. Reads the sheet and says what it found. Saving is a second step, done by the database function. */
export async function POST(request: Request) {
  return withLeaveUser(request, "history-read", 30, async ({ supabase }) => {
    const form = await request.formData().catch(() => null);
    const orgId = form?.get("orgId"), file = form?.get("file");
    if (typeof orgId !== "string" || !ID.test(orgId) || !(file instanceof File)) return leaveError("not_found");
    if (file.size > 1_000_000 || !/\.xlsx$/i.test(file.name)) return NextResponse.json({ error: "Upload the .xlsx sheet, up to 1 MB." }, { status: 400 });
    const ok = await supabase.rpc("leave_can_section", { p_org: orgId, p_section: "import" });
    if (ok.error || ok.data !== true) return leaveError("not_allowed", 403);
    try { return NextResponse.json(await readHistorySheet(await file.arrayBuffer(), Number(todayISO().slice(0, 4)))); }
    catch { return NextResponse.json({ error: "That file could not be read. Use the downloaded sheet and save it as .xlsx." }, { status: 400 }); }
  });
}
