import { NextResponse } from "next/server";
import { getBrand } from "@/lib/brand-icon";
import { gone } from "@/lib/leave/link/errors";
import { loadOrg, openLink } from "@/lib/leave/link/server";

export const dynamic = "force-dynamic";

/** The web app manifest for one person's link, so "Add to Home Screen" keeps this link (company name, logo, start_url = the link). */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await openLink(request, token, "manifest");
  if (ctx instanceof Response) return ctx.status === 404 ? gone() : ctx;
  const org = await loadOrg(ctx.db, ctx.member.org_id);
  const brand = await getBrand().catch(() => null);
  const name = org.name || "Time off";
  const path = `/l/${ctx.token.toLowerCase()}`;
  const logo = org.logo && /^data:image\/(png|jpeg|webp);base64,/.test(org.logo) ? org.logo : null;
  const type = logo ? logo.slice(5, logo.indexOf(";")) : "image/png";
  const icons = logo
    ? [{ src: logo, sizes: "256x256", type, purpose: "any" }]
    : [{ src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" }];
  return NextResponse.json({
    name, short_name: name.slice(0, 12), description: "Time off", id: path, start_url: path, scope: path, display: "standalone", display_override: ["standalone"],
    background_color: "#ffffff", theme_color: brand?.primaryColor || "#4f46e5", icons,
  }, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" } });
}
