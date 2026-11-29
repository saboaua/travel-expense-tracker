/** Helpers for the shelf tag camera: where to crop the photo, and whether the picture is sharp. Pure, so they can be tested. */

export type Box = { x: number; y: number; w: number; h: number };

/**
 * The part of the video picture that sits inside the frame the person sees. The video fills the screen like a "cover" background
 * (cropped at the sides or the top), so the frame on screen has to be mapped back to video pixels. `pad` adds a margin around the frame
 * (0.06 = 6%) so a tag that is a little off still comes through whole.
 */
export function cropRect(video: { w: number; h: number }, screen: { w: number; h: number }, frame: Box, pad = 0.06): Box {
  const scale = Math.max(screen.w / video.w, screen.h / video.h);
  const offX = (video.w * scale - screen.w) / 2;
  const offY = (video.h * scale - screen.h) / 2;
  const px = frame.w * pad, py = frame.h * pad;
  const x0 = Math.max(0, (frame.x - px + offX) / scale);
  const y0 = Math.max(0, (frame.y - py + offY) / scale);
  const x1 = Math.min(video.w, (frame.x + frame.w + px + offX) / scale);
  const y1 = Math.min(video.h, (frame.y + frame.h + py + offY) / scale);
  return { x: Math.round(x0), y: Math.round(y0), w: Math.max(1, Math.round(x1 - x0)), h: Math.max(1, Math.round(y1 - y0)) };
}

/** Size to save the cropped photo at: the long side never goes over `max` pixels */
export function fitWithin(w: number, h: number, max = 1600): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** How sharp a grey picture is: the variance of its edges (Laplacian). Text and barcodes in focus score high, a blur scores low. */
export function sharpness(gray: ArrayLike<number>, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  let sum = 0, sumSq = 0, n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      sum += v; sumSq += v * v; n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/** Below BLUR the picture is soft or moving; from GOOD up the tag text is crisp. In between says nothing. (Starting values, tuned on real shelves.) */
export const SHARP = { BLUR: 25, GOOD: 90 };
export type SharpHint = "blur" | "good" | "none";
export const hintFor = (score: number): SharpHint => (score < SHARP.BLUR ? "blur" : score >= SHARP.GOOD ? "good" : "none");
