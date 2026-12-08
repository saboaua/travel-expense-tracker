import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { NextResponse } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/sharing-server";
import { hashToken, isTokenShape } from "./crypto";
import { cookieName, cookieOptions, hashSession, isSessionValue, newSessionValue, SESSION_MS, sessionExpired } from "./session";
import { gone, linkJson, lockedOut, serverError, tooMany, wrongCode } from "./errors";
import { afterWrongCode } from "./state";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";

/** The one database client for these routes: service role, server only. */
export function serviceDb(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type LinkMember = { id: string; org_id: string; email: string; first_name: string | null; last_name: string | null; role: string; days_per_year: number | null };
export type LinkAccess = { member_id: string; token_enc: string; totp_enc: string | null; totp_confirmed_at: string | null; totp_last_step: number | null; failed: number; locked_at: string | null; opened_at: string | null };
export type LinkCtx = { db: SupabaseClient; token: string; tokenHash: string; member: LinkMember; access: LinkAccess; ip: string };

export const clientIp = (request: Request): string => request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";

const MEMBER_COLS = "id, org_id, email, first_name, last_name, role, days_per_year, status, access";
const ACCESS_COLS = "member_id, token_enc, totp_enc, totp_confirmed_at, totp_last_step, failed, locked_at, opened_at";

/** Finds the person a link belongs to, or null for any bad, replaced or removed link. */
export async function loadLink(db: SupabaseClient, token: string): Promise<{ member: LinkMember; access: LinkAccess } | null> {
  if (!isTokenShape(token)) return null;
  const a = await db.from("leave_link_access").select(ACCESS_COLS).eq("token_hash", hashToken(token)).maybeSingle();
  if (a.error || !a.data) return null;
  const access = a.data as unknown as LinkAccess;
  const m = await db.from("leave_members").select(MEMBER_COLS).eq("id", access.member_id).maybeSingle();
  const row = m.data as (LinkMember & { status: string; access: string }) | null;
  if (m.error || !row || row.status !== "joined" || row.access !== "link") return null;
  return { member: row, access };
}

/**
 * Every employee route starts here: same site, a per-visitor limit, a well-formed link, a per-link limit.
 * Anything wrong with the link answers the same "gone".
 */
export async function openLink(request: Request, token: string, key: string, limits: { ip: number; token: number } = { ip: 120, token: 120 }, windowSec = 600): Promise<LinkCtx | Response> {
  if (request.method !== "GET" && !sameOrigin(request)) return gone();
  const ip = clientIp(request);
  if (!(await rateLimit(`leave-link:${key}:ip:${ip}`, limits.ip, windowSec))) return tooMany();
  const db = serviceDb();
  if (!db) return serverError();
  if (!isTokenShape(token)) return gone();
  const tokenHash = hashToken(token);
  if (!(await rateLimit(`leave-link:${key}:tok:${tokenHash.slice(0, 24)}`, limits.token, windowSec))) return tooMany();
  const found = await loadLink(db, token);
  if (!found) return gone();
  return { db, token, tokenHash, ip, ...found };
}

function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** True when the request carries a live session cookie that belongs to this person. Slides the idle time forward. */
export async function hasSession(ctx: LinkCtx, request: Request): Promise<boolean> {
  const v = readCookie(request, cookieName(ctx.token));
  if (!isSessionValue(v)) return false;
  const r = await ctx.db.from("leave_link_sessions").select("id, last_seen, expires_at").eq("token_hash", hashSession(v)).eq("member_id", ctx.member.id).maybeSingle();
  const s = r.data as { id: string; last_seen: string; expires_at: string } | null;
  if (!s) return false;
  const now = Date.now();
  if (sessionExpired(Date.parse(s.last_seen), now) || Date.parse(s.expires_at) < now) { await ctx.db.from("leave_link_sessions").delete().eq("id", s.id); return false; }
  if (now - Date.parse(s.last_seen) > 600_000) await ctx.db.from("leave_link_sessions").update({ last_seen: new Date(now).toISOString(), expires_at: new Date(now + SESSION_MS).toISOString() }).eq("id", s.id);
  return true;
}

/** Starts a session for this person on this device and sets the cookie on the answer. */
export async function startSession(ctx: LinkCtx, request: Request, response: NextResponse): Promise<void> {
  const value = newSessionValue();
  const now = Date.now();
  // tidy: this person's expired sessions go
  await ctx.db.from("leave_link_sessions").delete().eq("member_id", ctx.member.id).lt("expires_at", new Date(now).toISOString());
  const ins = await ctx.db.from("leave_link_sessions").insert({ member_id: ctx.member.id, token_hash: hashSession(value), expires_at: new Date(now + SESSION_MS).toISOString(), user_agent: (request.headers.get("user-agent") ?? "").slice(0, 300) || null });
  if (ins.error) throw new Error("session");
  response.cookies.set(cookieName(ctx.token), value, cookieOptions(now));
}

/** A database refusal as the employee's answer (no detail about other people or the business). */
export function linkDbError(message: string): Response {
  const c = leaveCode(message);
  const text = c === "not_allowed" || c === null || c === "setup" ? "That did not work. Try again." : leaveMessage(c);
  return linkJson({ error: text, code: c ?? "error" }, { status: c === "setup" ? 500 : c === "not_allowed" ? 403 : 400 });
}

/** Writes one line in the business's history for a link event. A failure here never undoes the action. */
export async function auditLink(db: SupabaseClient, orgId: string, actorId: string | null, action: string, memberId: string): Promise<void> {
  try { await db.from("leave_audit").insert({ org_id: orgId, actor_id: actorId, table_name: "leave_link", action, before: null, after: { member_id: memberId } }); }
  catch (e) { console.error("[leave link audit]", e instanceof Error ? e.message : e); }
}

export type LinkOrg = { name: string; logo: string | null; timezone: string };
export async function loadOrg(db: SupabaseClient, orgId: string): Promise<LinkOrg> {
  const { data } = await db.from("leave_orgs").select("name, logo, timezone").eq("id", orgId).maybeSingle();
  const o = data as { name?: string; logo?: string | null; timezone?: string } | null;
  return { name: o?.name ?? "", logo: o?.logo ?? null, timezone: o?.timezone ?? "UTC" };
}

/** The wrong-code path shared by the code page: count it atomically, lock at five and end every signed-in phone. */
export async function registerWrongCode(ctx: LinkCtx): Promise<Response> {
  const r = await ctx.db.rpc("leave_link_fail", { p_member: ctx.member.id, p_max: 5 });
  const row = (Array.isArray(r.data) ? r.data[0] : r.data) as { r_failed?: number; r_locked?: boolean } | null;
  if (r.error || !row) return serverError();
  const next = afterWrongCode(Math.max(0, Number(row.r_failed) - 1));
  if (row.r_locked) {
    await ctx.db.from("leave_link_sessions").delete().eq("member_id", ctx.member.id);
    await auditLink(ctx.db, ctx.member.org_id, null, "LOCKED", ctx.member.id);
    return lockedOut();
  }
  return wrongCode(next.left);
}
