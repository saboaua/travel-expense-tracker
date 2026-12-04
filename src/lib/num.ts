/** Small number helpers shared across the app. Nothing here imports anything, so any module can use it. */
export const round2 = (n: number) => Math.round(n * 100) / 100;
export const pad2 = (n: number) => String(n).padStart(2, "0");
