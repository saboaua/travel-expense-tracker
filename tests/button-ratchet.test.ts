import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Buttons are styled in ONE place: src/components/ui/button.tsx (variants, sizes, block).
// Hand-styled <button> tags are being migrated to <Button>; this count may only go down.
// When you migrate more, lower BASELINE to the new number. Never raise it: add a variant instead.
const BASELINE = 113;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : [];
  });
}
const count = walk("src").filter((f) => !f.endsWith("ui/button.tsx") && !f.endsWith("ui/chip.tsx")).reduce((n, f) => n + (readFileSync(f, "utf8").match(/<button\b/g)?.length ?? 0), 0);
assert.ok(count <= BASELINE, `${count} raw <button> tags, up from ${BASELINE}. Use <Button> from "@/components/ui/button" (add a variant there if none fits).`);
assert.equal(count, BASELINE, `Good: down to ${count} raw <button> tags. Lower BASELINE in tests/button-ratchet.test.ts to ${count} so it stays down.`);
console.log("button ratchet ok", count);
