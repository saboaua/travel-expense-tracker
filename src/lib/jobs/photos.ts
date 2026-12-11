import { createClient } from "@/lib/supabase/client";
import { fitSize, photoPath } from "@/lib/jobs/fields";

/** A phone photo shrunk to a JPEG of about 150 to 400 KB, so uploads are fast on a weak connection. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const { w, h } = fitSize(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.8));
  if (!blob) throw new Error("no image");
  return blob;
}

/** Uploads one photo of a job and gives its path. */
export async function uploadJobPhoto(org: string, job: string, file: File): Promise<string> {
  const blob = await shrinkPhoto(file);
  const path = photoPath(org, job, crypto.randomUUID());
  const r = await createClient().storage.from("job-photos").upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (r.error) throw new Error(r.error.message);
  return path;
}
export async function removeJobPhoto(path: string): Promise<void> { await createClient().storage.from("job-photos").remove([path]); }
/** Links to look at photos (they work for an hour). */
export async function photoLinks(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const r = await createClient().storage.from("job-photos").createSignedUrls(paths, 3600);
  const out: Record<string, string> = {};
  for (const x of r.data ?? []) if (x.path && x.signedUrl) out[x.path] = x.signedUrl;
  return out;
}
