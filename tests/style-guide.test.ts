import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUTTON_SIZES, BUTTON_VARIANTS } from "../src/components/ui/button";
import { ALERT_VARIANTS } from "../src/components/ui/alert";

// The style guide (/admin/ui) lists what the components export, so a new look appears there on its own.
for (const v of ["default", "destructive", "outline", "secondary", "ghost", "link", "tint", "dangerOutline"]) assert.ok(BUTTON_VARIANTS.includes(v as never), `button variant ${v}`);
for (const s of ["default", "sm", "lg", "icon", "xl"]) assert.ok(BUTTON_SIZES.includes(s as never), `button size ${s}`);
assert.deepEqual([...ALERT_VARIANTS].sort(), ["error", "info", "success", "warning"]);

const page = readFileSync("src/app/(dashboard)/admin/ui/page.tsx", "utf8");
for (const name of ["BUTTON_VARIANTS", "BUTTON_SIZES", "ALERT_VARIANTS", "ToggleChip", "Tabs", "Switch"]) assert.ok(page.includes(name), `style guide shows ${name}`);

// Admin-only: the page is not a feature path, so it stays behind the admin check, and the hub links to it.
import { ruleForPath } from "../src/lib/access";
assert.deepEqual(ruleForPath("/admin/ui"), { kind: "adminOnly" });
assert.ok(readFileSync("src/app/(dashboard)/admin/settings/page.tsx", "utf8").includes('href: "/admin/ui"'));
console.log("style guide ok");
