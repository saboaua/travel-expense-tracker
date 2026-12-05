import { FlatCompat } from "@eslint/eslintrc";
import { dirname } from "path";
import { fileURLToPath } from "url";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  { ignores: [".next/**", "node_modules/**", "public/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    // Buttons are styled once, in src/components/ui/button.tsx. Hand-styled ones are being migrated (see tests/button-ratchet.test.ts).
    files: ["src/**/*.tsx"],
    ignores: ["src/components/ui/button.tsx", "src/components/ui/chip.tsx"],
    rules: {
      "no-restricted-syntax": ["warn", { selector: "JSXOpeningElement[name.name='button'] > JSXAttribute[name.name='className']", message: "Use <Button> from @/components/ui/button (add a variant there if none fits) instead of styling a raw <button>." }],
    },
  },
];

export default config;
