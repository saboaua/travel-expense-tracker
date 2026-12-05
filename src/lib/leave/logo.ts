/** A business logo is kept as a small image inside the business record. */
export const LOGO_MAX_PICK_BYTES = 2 * 1024 * 1024;
export const LOGO_MAX_CHARS = 150000;
export const LOGO_SIDE = 256;
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

/** Is this text a logo the database will accept: a PNG, JPEG or WebP data URL of a sensible size? */
export const isLogoData = (v: unknown): v is string => typeof v === "string" && v.length <= LOGO_MAX_CHARS && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v);

/** The size to draw a picture at so its long side is at most `side`; a small one is kept as it is. */
export function logoSize(width: number, height: number, side = LOGO_SIDE): { width: number; height: number } {
  const longer = Math.max(width, height, 1);
  const scale = Math.min(1, side / longer);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Why a picked file cannot be used, or null when it can. */
export function logoFileProblem(file: { type: string; size: number }): string | null {
  if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return "Choose a PNG, JPG or WebP picture.";
  if (file.size > LOGO_MAX_PICK_BYTES) return "That picture is over 2 MB. Choose a smaller one.";
  return null;
}

/** Shrinks a picked picture to a small logo (keeping its shape and any see-through areas) and returns it as a data URL. */
export async function makeLogo(file: File): Promise<string> {
  const problem = logoFileProblem(file);
  if (problem) throw new Error(problem);
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    for (const side of [LOGO_SIDE, 192, 128]) {
      const { width, height } = logoSize(bitmap.width, bitmap.height, side);
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("This browser cannot prepare the picture.");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, width, height);
      for (const [type, q] of [["image/png", undefined], ["image/webp", 0.9]] as const) {
        const url = canvas.toDataURL(type, q);
        if (isLogoData(url)) return url;
      }
    }
  } finally { bitmap.close(); }
  throw new Error("That picture is too detailed to use as a logo. Choose a simpler one.");
}
