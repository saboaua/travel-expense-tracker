import { cropRect, fitWithin, hintFor, sharpness } from "../src/lib/tag-photo";

let failed = 0;
function eq(name: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { failed++; console.error(`FAIL ${name}\n  got  ${g}\n  want ${w}`); }
}

// A 1920x1080 video on a 400x800 portrait screen: scale 800/1080, the sides are cut off
const k = 800 / 1080;
const full = cropRect({ w: 1920, h: 1080 }, { w: 400, h: 800 }, { x: 0, y: 0, w: 400, h: 800 }, 0);
eq("the whole screen maps to the middle of the video", [full.y, full.h, full.w], [0, 1080, Math.round(400 / k)]);
eq("centred in the video", full.x, Math.round((1920 - 400 / k) / 2));
const f = cropRect({ w: 1920, h: 1080 }, { w: 400, h: 800 }, { x: 20, y: 300, w: 360, h: 225 }, 0);
eq("a frame inside the screen maps inside the video", [f.w, f.h], [Math.round(360 / k), Math.round(225 / k)]);
const padded = cropRect({ w: 1920, h: 1080 }, { w: 400, h: 800 }, { x: 20, y: 300, w: 360, h: 225 }, 0.1);
eq("padding makes it a little bigger", padded.w > f.w && padded.h > f.h, true);
const edge = cropRect({ w: 1920, h: 1080 }, { w: 400, h: 800 }, { x: 0, y: 0, w: 400, h: 800 }, 0.2);
eq("never outside the video", edge.x >= 0 && edge.y >= 0 && edge.x + edge.w <= 1920 && edge.y + edge.h <= 1080, true);
// Wide video on a screen of the same shape: no cut at all
eq("same shape, no offset", cropRect({ w: 1000, h: 500 }, { w: 500, h: 250 }, { x: 50, y: 25, w: 100, h: 50 }, 0), { x: 100, y: 50, w: 200, h: 100 });

eq("fitWithin keeps small photos", fitWithin(800, 500), { w: 800, h: 500 });
eq("fitWithin shrinks big photos", fitWithin(3200, 2000, 1600), { w: 1600, h: 1000 });

// Sharpness: stripes (crisp) beat a smooth ramp (blur) and a flat grey
const W = 64, H = 40;
const stripes = Array.from({ length: W * H }, (_, i) => ((i % W) % 4 < 2 ? 20 : 230));
const ramp = Array.from({ length: W * H }, (_, i) => Math.round(((i % W) / W) * 255));
const flat = Array.from({ length: W * H }, () => 128);
eq("flat is 0", sharpness(flat, W, H), 0);
eq("stripes are sharper than a ramp", sharpness(stripes, W, H) > sharpness(ramp, W, H) * 50, true);
eq("hints", [hintFor(0), hintFor(24), hintFor(50), hintFor(90), hintFor(500)], ["blur", "blur", "none", "good", "good"]);
eq("tiny picture is 0", sharpness([1, 2], 2, 1), 0);

process.exit(failed ? 1 : 0);
