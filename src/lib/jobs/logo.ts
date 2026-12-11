import type { PdfBusiness } from "@/lib/jobs/invoice-pdf";

/** The business's stored logo (a data URL) as bytes the PDF can embed. PNG and JPEG go straight in; WebP is redrawn as PNG. No logo, or one that cannot be read, gives null (the PDF then draws the initials placeholder). */
export async function logoForPdf(logo: string | null | undefined): Promise<PdfBusiness["logo"]> {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(logo ?? "");
  if (!m) return null;
  const toBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (m[1] === "png") return { bytes: toBytes(m[2]), type: "png" };
  if (m[1] === "jpeg") return { bytes: toBytes(m[2]), type: "jpg" };
  try {
    const img = new Image();
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error("logo")); img.src = logo!; });
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d")!.drawImage(img, 0, 0);
    return { bytes: toBytes(c.toDataURL("image/png").split(",")[1]), type: "png" };
  } catch { return null; }
}
