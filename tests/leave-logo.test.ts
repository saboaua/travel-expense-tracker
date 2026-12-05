import assert from "node:assert/strict";
import { isLogoData, logoFileProblem, logoSize, LOGO_MAX_CHARS } from "../src/lib/leave/logo";

assert.deepEqual(logoSize(1024, 512), { width: 256, height: 128 }, "the long side is shrunk to 256");
assert.deepEqual(logoSize(100, 60), { width: 100, height: 60 }, "a small logo is kept as it is");
assert.deepEqual(logoSize(0, 0), { width: 1, height: 1 }, "never zero");
assert.equal(isLogoData("data:image/png;base64,iVBORw0KGgo="), true);
assert.equal(isLogoData("data:image/svg+xml;base64,PHN2Zz4="), false, "SVG can carry scripts: not accepted");
assert.equal(isLogoData("data:text/html;base64,PGI+"), false);
assert.equal(isLogoData("https://x.test/logo.png"), false);
assert.equal(isLogoData(`data:image/png;base64,${"A".repeat(LOGO_MAX_CHARS)}`), false, "too big");
assert.equal(isLogoData(null), false);
assert.equal(logoFileProblem({ type: "image/png", size: 1000 }), null);
assert.match(logoFileProblem({ type: "image/svg+xml", size: 10 }) ?? "", /PNG, JPG or WebP/);
assert.match(logoFileProblem({ type: "image/png", size: 3 * 1024 * 1024 }) ?? "", /2 MB/);
console.log("leave logo ok");
