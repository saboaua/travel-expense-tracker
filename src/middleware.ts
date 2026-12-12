import { type NextRequest, NextResponse } from "next/server";
import { resolveSession } from "@/lib/supabase/middleware";
import { createServerClient } from "@supabase/ssr";
import { isTempPasswordExpired } from "@/lib/temp-password-config";
import { canAccessPath, clientRedirect, ruleForPath } from "@/lib/access";
import { loadPermissions } from "@/lib/access-server";
import { cachedPermissions, cachedRole, rememberPermissions, rememberRole } from "@/lib/role-cache";
import { metaFromRequest, writeSecurityEvent } from "@/lib/security-log";
import { sameOrigin } from "@/lib/same-origin";
import { buildCsp, cspHeaderName, makeNonce } from "@/lib/csp";

/** API paths other servers call, with their own secret. */
const CROSS_SITE_OK = ["/api/telegram/", "/api/email/inbound", "/api/email/gmail", "/api/csp-report", "/api/cron/"];

async function handle(request: NextRequest) {
  // First refresh the session
  const { response, user } = await resolveSession(request);

  // If updateSession already redirected (e.g. to /login), respect it
  if (response.headers.get("location")) {
    return response;
  }

  const path = request.nextUrl.pathname;

  // A page on another site must not be able to make this browser change anything through the API (a browser always sends Origin on a cross-site POST).
  // Callers that are not browsers (Telegram, inbound email, scheduled jobs, CSP reports) are left out; they carry their own secret.
  if (path.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(request.method) && !CROSS_SITE_OK.some((p) => path.startsWith(p)) && !sameOrigin(request)) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  // Public routes that don't need further checks
  const publicPaths = ["/login", "/forgot-password", "/reset-password", "/auth", "/privacy", "/contact", "/api/support", "/api/request-account", "/invite/", "/api/auth/login", "/api/csp-report", "/api/version", "/s/", "/l/", "/api/leave/l/", "/book/", "/api/book/", "/report/", "/api/report/"];
  if (publicPaths.some((p) => path.startsWith(p))) {
    return response;
  }

  // Block public signup completely
  if (path.startsWith("/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Check must_change_password for authenticated users
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll() {
          // no-op here; session already handled
        },
      },
    }
  );

  if (user) {
    // A person recently seen with a normal sign-in needs no new database question on every page
    const knownRole = cachedRole(user.id);
    const profile: { role?: unknown; must_change_password?: boolean | null } | null = knownRole
      ? { role: knownRole, must_change_password: false }
      : (await supabase.from("profiles").select("role, must_change_password").eq("id", user.id).single()).data;
    if (!knownRole && profile && !profile.must_change_password) rememberRole(user.id, (profile.role as string) || "user");

    // Expiry lives in a separate query so the app keeps working if the SQL migration has not run yet
    let expiresAt: string | null = null;
    if (profile?.must_change_password) {
      const { data: exp } = await supabase
        .from("profiles")
        .select("temp_password_expires_at")
        .eq("id", user.id)
        .single();
      expiresAt = (exp?.temp_password_expires_at as string | null) ?? null;
    }

    // Temporary password past its expiry: end the session and send them back to sign in
    if (isTempPasswordExpired(profile?.must_change_password, expiresAt)) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "?expired=1";
      await writeSecurityEvent(metaFromRequest(request), {
        eventType: "temp_password_expired",
        severity: "warning",
        emailAttempted: user.email,
        userId: user.id,
        details: { path, where: "middleware" },
      });
      const redirect = NextResponse.redirect(url);
      request.cookies
        .getAll()
        .filter((c) => c.name.startsWith("sb-"))
        .forEach((c) => redirect.cookies.set(c.name, "", { maxAge: 0, path: "/" }));
      return redirect;
    }

    if (profile?.must_change_password && !path.startsWith("/change-password")) {
      const url = request.nextUrl.clone();
      url.pathname = "/change-password";
      return NextResponse.redirect(url);
    }

    // Protect pages with the same role rules as the navigation (admin pages and feature sections)
    const role = (profile?.role as string) || "user";
    // A person who only has an IPTV client login gets their one page, wherever they try to go
    const toClientPage = clientRedirect(role, path);
    if (toClientPage) {
      const url = request.nextUrl.clone();
      url.pathname = toClientPage;
      url.search = "";
      return NextResponse.redirect(url);
    }
    if (role !== "admin" && ruleForPath(path).kind !== "open") {
      const perms = cachedPermissions(role) ?? (await loadPermissions(supabase, role));
      rememberPermissions(role, perms);
      // A person who joined a business (accepted an invite) may open its vacation & sick leave, whatever their role includes
      const rule = ruleForPath(path);
      const joinedLeave = !canAccessPath(role, perms, path) && rule.kind === "feature" && rule.key === "leave"
        && ((await supabase.from("leave_members").select("id").eq("user_id", user.id).eq("status", "joined").limit(1)).data ?? []).length > 0;
      if (!joinedLeave && !canAccessPath(role, perms, path)) {
        await writeSecurityEvent(metaFromRequest(request), {
          eventType: "access_denied",
          severity: "warning",
          emailAttempted: user.email,
          userId: user.id,
          details: { path, role },
        });
        const url = request.nextUrl.clone();
        url.pathname = "/";
        return NextResponse.redirect(url);
      }
    }
  } else if (path.startsWith("/admin")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  return response;
}

export async function middleware(request: NextRequest) {
  // Content-Security-Policy with a fresh nonce. It is put on the request too, so Next.js adds the nonce to its scripts.
  const enforce = process.env.CSP_ENFORCE === "1";
  const nonce = makeNonce();
  const csp = buildCsp({ nonce, dev: process.env.NODE_ENV !== "production", supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, turnstile: !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY });
  const name = cspHeaderName(enforce);
  request.headers.set("x-nonce", nonce);
  request.headers.set(name, csp);

  const response = await handle(request);
  response.headers.set(name, csp);
  response.headers.set("Reporting-Endpoints", 'csp="/api/csp-report"');
  // A private time-off link: out of search engines, not passed on in Referer, never cached
  const p = request.nextUrl.pathname;
  if (p.startsWith("/l/") || p.startsWith("/api/leave/l/") || p.startsWith("/book/") || p.startsWith("/api/book/") || p.startsWith("/report/") || p.startsWith("/api/report/")) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Referrer-Policy", "no-referrer");
    if (p.startsWith("/l/") || p.startsWith("/book/") || p.startsWith("/report/")) response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.json|tesseract/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
