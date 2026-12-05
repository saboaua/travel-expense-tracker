import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cronAuthorized } from "@/lib/cron-auth";

/**
 * The start of every scheduled job: refuses a request without the secret, then gives the job a database client that
 * bypasses row security. A job returns `gate.error` when there is one, otherwise it uses `gate.db`.
 * `alsoPing` lets the reminder ping secret open the job too.
 */
export function cronGate(req: Request, alsoPing = false): { db: SupabaseClient } | { error: NextResponse } {
  if (!cronAuthorized(req) && !(alsoPing && cronAuthorized(req, "REMINDER_PING_SECRET"))) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { error: NextResponse.json({ error: "Service role key missing" }, { status: 503 }) };
  return { db: createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }) };
}
