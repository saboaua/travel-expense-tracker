import { NextResponse } from "next/server";
import { isAllowedPhotoUrl, PHOTO_USER_AGENT } from "@/lib/destination";
import { shrinkPhoto } from "@/lib/photo-resize";

const MAX_BYTES = 6 * 1024 * 1024;

/**
 * Serves a destination photo from Wikimedia through our own address, so the browser never has to reach
 * Wikimedia itself (hotlink limits, blockers and the page's Content-Security-Policy cannot break it) and the
 * picture is cached for a day. Only upload.wikimedia.org addresses are accepted.
 */

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const src = params.get("u");
  if (!isAllowedPhotoUrl(src)) return new NextResponse("Not found", { status: 404 });
  try {
    // Redirects are followed by hand so every hop is checked BEFORE it is requested (never a request to a host we did not allow)
    let target = src as string;
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      const r = await fetch(target, {
        headers: { "User-Agent": PHOTO_USER_AGENT, Accept: "image/*" },
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      });
      if (r.status >= 300 && r.status < 400) {
        const next = new URL(r.headers.get("location") || "", target).toString();
        if (!isAllowedPhotoUrl(next)) return new NextResponse("Not found", { status: 404 });
        target = next;
        continue;
      }
      res = r;
      break;
    }
    if (!res) return new NextResponse("Not found", { status: 404 });
    const type = res.headers.get("content-type") || "";
    if (!res.ok || !/^image\/(jpeg|png|webp)/.test(type)) return new NextResponse("Not found", { status: 404 });
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) return new NextResponse("Not found", { status: 404 });
    const small = await shrinkPhoto(bytes);
    return new NextResponse(small.body as unknown as BodyInit, {
      headers: { "Content-Type": small.shrunk ? small.type : type, "Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
