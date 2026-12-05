import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/sharing-server";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";

export const leaveError = (code: string | null, status = 400) => NextResponse.json({ error: leaveMessage(code), code }, { status, headers: { "Cache-Control": "no-store" } });

type Ctx = { supabase: Awaited<ReturnType<typeof createClient>>; userId: string; email: string | null };

/** Every leave route starts here: a same-site request, a person whose sign-in the server has just checked, and a rate limit. */
export async function withLeaveUser(request: Request, key: string, max: number, run: (ctx: Ctx) => Promise<Response>): Promise<Response> {
  if (!sameOrigin(request)) return leaveError("not_allowed", 403);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return leaveError("not_signed_in", 401);
  if (!(await rateLimit(`leave:${key}:${data.user.id}`, max, 3600))) return leaveError(null, 429);
  try { return await run({ supabase, userId: data.user.id, email: data.user.email ?? null }); }
  catch (e) { console.error("[leave]", e instanceof Error ? e.message : e); return leaveError(null, 500); }
}

/** Turns a database refusal into the route's answer. */
export const dbError = (message: string) => { const c = leaveCode(message); return leaveError(c, c === "setup" ? 500 : c === "not_allowed" ? 403 : 400); };
