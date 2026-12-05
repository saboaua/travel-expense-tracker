import { NextResponse } from "next/server";
import { requireAdminService, isMissingTable } from "@/lib/admin-roles-api";
import { logAudit } from "@/lib/audit";
import { BUSINESS_PLAN_COLS, parseBusinessPlan } from "@/lib/leave/business-plans";
import { todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";
const MISSING = "Business plans are not set up yet. Run supabase/migration_leave_5.sql in the Supabase SQL Editor.";

/** Every Business Pro plan, with how many owners are on it right now. */
export async function GET() {
  const ctx = await requireAdminService();
  if ("error" in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  const { data, error } = await ctx.admin.from("leave_business_plans").select(BUSINESS_PLAN_COLS).order("sort").order("monthly_price");
  if (error) return NextResponse.json({ error: isMissingTable(error.message) ? MISSING : error.message, setupNeeded: isMissingTable(error.message) }, { status: isMissingTable(error.message) ? 200 : 500 });
  const today = todayISO();
  const { data: owners } = await ctx.admin.from("leave_owner_plans").select("plan_id, ends_on");
  const live = new Map<string, number>();
  for (const o of owners ?? []) if (o.plan_id && (!o.ends_on || o.ends_on >= today)) live.set(o.plan_id as string, (live.get(o.plan_id as string) ?? 0) + 1);
  return NextResponse.json({ plans: (data ?? []).map((p) => ({ ...p, owners: live.get(p.id as string) ?? 0 })) });
}

/** Body: a plan, with an id to change one. Plans already bought keep the limits they were bought with. */
export async function POST(request: Request) {
  const ctx = await requireAdminService();
  if ("error" in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  const body = await request.json().catch(() => ({}));
  const parsed = parseBusinessPlan(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const id = typeof body.id === "string" && body.id ? body.id : null;
  const res = id
    ? await ctx.admin.from("leave_business_plans").update(parsed.value).eq("id", id).select("id").maybeSingle()
    : await ctx.admin.from("leave_business_plans").insert(parsed.value).select("id").maybeSingle();
  if (res.error) return NextResponse.json({ error: isMissingTable(res.error.message) ? MISSING : res.error.message }, { status: 500 });
  if (!res.data) return NextResponse.json({ error: "That plan no longer exists." }, { status: 404 });
  await logAudit({ actorId: ctx.me.id, actorEmail: ctx.me.email, action: id ? "business_plan.updated" : "business_plan.created", entityType: "business_plan", entityId: res.data.id as string, details: { name: parsed.value.name, businesses: parsed.value.businesses, seats: parsed.value.seats, monthly: parsed.value.monthly_price, yearly: parsed.value.yearly_price, active: parsed.value.active } });
  return NextResponse.json({ ok: true, id: res.data.id });
}

/** ?id=…  Removes a plan. People who already bought it keep what they paid for until it ends. */
export async function DELETE(request: Request) {
  const ctx = await requireAdminService();
  if ("error" in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!id) return NextResponse.json({ error: "Choose a plan." }, { status: 400 });
  const { error } = await ctx.admin.from("leave_business_plans").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await logAudit({ actorId: ctx.me.id, actorEmail: ctx.me.email, action: "business_plan.deleted", entityType: "business_plan", entityId: id, details: {} });
  return NextResponse.json({ ok: true });
}
