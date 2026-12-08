"use client";
/* eslint-disable no-restricted-syntax -- full-screen camera controls drawn over live video, not page buttons */

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, X, Zap, ZapOff } from "lucide-react";
import { cropRect, fitWithin, hintFor, sharpness, type Box } from "@/lib/tag-photo";

const TIP_KEY = "lifolio-tag-camera-tip";
const seen = (): boolean => { try { return localStorage.getItem(TIP_KEY) === "1"; } catch { return false; } };
const markSeen = () => { try { localStorage.setItem(TIP_KEY, "1"); } catch { /* private mode: the tip just shows again */ } };

/**
 * A camera made for shelf price tags: a tag-shaped frame with the rest dimmed, a hint while you aim, a light button, and the photo is
 * cropped to the frame so the reader gets the tag big and sharp. If the browser has no camera to give (blocked, or none), the phone's own
 * camera opens instead through onFallback, so adding a price never gets stuck.
 */
export function TagCamera({ onPhoto, onClose, onFallback }: { onPhoto: (f: File) => void; onClose: () => void; onFallback: () => void }) {
  const [tip, setTip] = useState(() => !seen());
  const [shot, setShot] = useState<{ url: string; file: File } | null>(null);
  const [live, setLive] = useState(false);
  const [hint, setHint] = useState<"blur" | "good" | "none">("none");
  const [torchOk, setTorchOk] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const url = useRef<string | null>(null);

  const stop = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; }, []);
  useEffect(() => () => { stop(); if (url.current) URL.revokeObjectURL(url.current); }, [stop]);

  // The camera starts once the tip is out of the way (so the permission question comes right before the picture)
  useEffect(() => {
    if (tip || shot) return;
    let dead = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        const v = video.current;
        if (v) { v.srcObject = s; await v.play().catch(() => {}); }
        const caps = s.getVideoTracks()[0]?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        setTorchOk(!!caps?.torch);
        setLive(true);
      } catch {
        if (!dead) onFallback(); // blocked or no camera: the phone's own camera takes over
      }
    })();
    return () => { dead = true; stop(); setLive(false); setTorchOn(false); };
  }, [tip, shot, onFallback, stop]);

  const frameBox = (): Box | null => {
    const b = box.current?.getBoundingClientRect(); const f = frame.current?.getBoundingClientRect();
    if (!b || !f) return null;
    return { x: f.left - b.left, y: f.top - b.top, w: f.width, h: f.height };
  };

  // Every half second: is the picture in the frame sharp?
  useEffect(() => {
    if (!live) return;
    const c = document.createElement("canvas"); c.width = 96; c.height = 60;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    const id = window.setInterval(() => {
      const v = video.current; const fb = frameBox(); const b = box.current?.getBoundingClientRect();
      if (!ctx || !v || !fb || !b || !v.videoWidth) return;
      const r = cropRect({ w: v.videoWidth, h: v.videoHeight }, { w: b.width, h: b.height }, fb, 0);
      ctx.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, 96, 60);
      const px = ctx.getImageData(0, 0, 96, 60).data;
      const gray = new Uint8ClampedArray(96 * 60);
      for (let i = 0; i < gray.length; i++) gray[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
      setHint(hintFor(sharpness(gray, 96, 60)));
    }, 500);
    return () => window.clearInterval(id);
  }, [live]);

  const toggleTorch = async () => {
    const t = stream.current?.getVideoTracks()[0];
    if (!t) return;
    try { await t.applyConstraints({ advanced: [{ torch: !torchOn } as MediaTrackConstraintSet] }); setTorchOn(!torchOn); } catch { setTorchOk(false); }
  };

  const take = () => {
    const v = video.current; const fb = frameBox(); const b = box.current?.getBoundingClientRect();
    if (!v || !fb || !b || !v.videoWidth) return;
    const r = cropRect({ w: v.videoWidth, h: v.videoHeight }, { w: b.width, h: b.height }, fb);
    const out = fitWithin(r.w, r.h);
    const c = document.createElement("canvas"); c.width = out.w; c.height = out.h;
    c.getContext("2d")?.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, out.w, out.h);
    c.toBlob((blob) => {
      if (!blob) return;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      setShot({ url: url.current, file: new File([blob], "shelf-tag.jpg", { type: "image/jpeg" }) });
    }, "image/jpeg", 0.92);
  };

  const close = () => { stop(); onClose(); };
  const hintText = hint === "good" ? "Looks good, hold steady" : hint === "blur" ? "Hold steady" : "Fill the frame with the whole tag";

  return (
    <div ref={box} className="app-frame anim-fade fixed inset-0 z-[70] overflow-hidden bg-black text-white" role="dialog" aria-modal="true" aria-label="Photograph the shelf tag" data-testid="tag-camera">
      <video ref={video} playsInline muted autoPlay className="absolute inset-0 h-full w-full object-cover" aria-hidden="true" />

      {!shot && (
        <>
          {/* the frame: the box-shadow dims everything around it */}
          <div ref={frame} className="absolute left-5 right-5 top-[24%] mx-auto aspect-[1.6/1] max-w-xl rounded-2xl shadow-[0_0_0_100vmax_rgba(0,0,0,0.55)]" data-testid="tag-frame" aria-hidden="true">
            <span className="absolute -left-0.5 -top-0.5 h-7 w-7 rounded-tl-2xl border-l-4 border-t-4 border-white" />
            <span className="absolute -right-0.5 -top-0.5 h-7 w-7 rounded-tr-2xl border-r-4 border-t-4 border-white" />
            <span className="absolute -bottom-0.5 -left-0.5 h-7 w-7 rounded-bl-2xl border-b-4 border-l-4 border-white" />
            <span className="absolute -bottom-0.5 -right-0.5 h-7 w-7 rounded-br-2xl border-b-4 border-r-4 border-white" />
          </div>
          <div className="absolute inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] flex items-center justify-between">
            <button type="button" onClick={close} aria-label="Close the camera" className="flex h-11 w-11 items-center justify-center rounded-full bg-black/50" data-testid="tag-close"><X className="h-5 w-5" aria-hidden="true" /></button>
            {torchOk && <button type="button" onClick={toggleTorch} aria-pressed={torchOn} aria-label="Light" className="flex h-11 w-11 items-center justify-center rounded-full bg-black/50">{torchOn ? <Zap className="h-5 w-5" aria-hidden="true" /> : <ZapOff className="h-5 w-5" aria-hidden="true" />}</button>}
          </div>
          <p role="status" className={`absolute left-1/2 top-[calc(24%-3.5rem)] -translate-x-1/2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${hint === "good" ? "bg-emerald-600/90" : "bg-black/60"}`} data-testid="tag-hint">{hintText}</p>
          <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <button type="button" onClick={take} disabled={!live} aria-label="Take photo" data-testid="tag-shutter" className="press flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-white disabled:opacity-40"><span className="h-14 w-14 rounded-full bg-white" /></button>
            <button type="button" onClick={() => { stop(); onFallback(); }} className="min-h-11 px-4 text-sm underline underline-offset-2 opacity-90" data-testid="tag-native">Use the phone camera instead</button>
          </div>
        </>
      )}

      {shot && (
        <div className="absolute inset-0 flex flex-col gap-3 bg-black p-4 pt-[max(1rem,env(safe-area-inset-top))]" data-testid="tag-review">
          <h2 className="text-lg font-bold">Can you read the price?</h2>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shot.url} alt="The tag you just photographed" className="min-h-0 flex-1 rounded-xl object-contain" />
          <button type="button" onClick={() => { stop(); onPhoto(shot.file); }} className="press flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 font-bold text-primary-foreground" data-testid="tag-use"><Check className="h-5 w-5" aria-hidden="true" />Use this photo</button>
          <button type="button" onClick={() => setShot(null)} className="min-h-12 rounded-xl bg-white/15 px-4 font-semibold" data-testid="tag-retake">Retake</button>
        </div>
      )}

      {tip && (
        <div className="absolute inset-0 flex items-end justify-center bg-black/70 sm:items-center sm:p-4" data-testid="tag-tip">
          <div className="anim-sheet w-full max-w-md rounded-t-2xl bg-card p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-foreground sm:rounded-2xl">
            <h2 className="text-lg font-bold">Get close to the tag</h2>
            <p className="text-sm text-muted-foreground">The name, barcode and price must be easy to read.</p>
            <div className="my-3 grid grid-cols-2 gap-3 text-xs font-semibold">
              <div className="overflow-hidden rounded-xl border"><div className="relative h-20 bg-slate-300"><div className="absolute left-[38%] top-[36%] h-[28%] w-[24%] bg-white" /></div><p className="p-2 text-red-600">Too far</p></div>
              <div className="overflow-hidden rounded-xl border"><div className="relative h-20 bg-white text-slate-900"><span className="absolute left-2 top-1.5 text-[9px] font-bold">GOYA BLACK BEANS</span><span className="absolute inset-x-2 top-6 h-3" style={{ background: "repeating-linear-gradient(90deg,#222 0 1px,#fff 1px 3px)" }} /><span className="absolute bottom-1 left-2 text-base font-extrabold">FL. 3.85</span></div><p className="p-2 text-emerald-700">Just right</p></div>
            </div>
            <button type="button" onClick={() => { markSeen(); setTip(false); }} className="press min-h-12 w-full rounded-xl bg-primary font-bold text-primary-foreground" data-testid="tag-tip-ok">Open camera</button>
            <button type="button" onClick={close} className="mt-1 min-h-11 w-full text-sm text-muted-foreground">Not now</button>
          </div>
        </div>
      )}
    </div>
  );
}
