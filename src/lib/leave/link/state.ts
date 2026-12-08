export const MAX_FAILURES = 5;
export type LinkStep = "setup" | "code" | "locked" | "ready" | "gone";

export type LinkFacts = { exists: boolean; confirmed: boolean; locked: boolean; hasSession: boolean };

/** What the page should show. A missing, replaced or removed link is always "gone". */
export function linkStep(f: LinkFacts): LinkStep {
  if (!f.exists) return "gone";
  if (f.locked) return "locked";
  if (!f.confirmed) return "setup";
  return f.hasSession ? "ready" : "code";
}

/** After one more wrong code: the new count and whether the link is now locked. */
export function afterWrongCode(failed: number, max = MAX_FAILURES): { failed: number; locked: boolean; left: number } {
  const n = failed + 1;
  return { failed: n, locked: n >= max, left: Math.max(0, max - n) };
}

/** The status HR sees on the People list. */
export const linkStateOf = (f: { confirmed: boolean; locked: boolean }): "unopened" | "active" | "locked" => (f.locked ? "locked" : f.confirmed ? "active" : "unopened");
