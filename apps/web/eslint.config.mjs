import tseslint from "typescript-eslint";
import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  { ignores: [".next/**", "next-env.d.ts"] },
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [...tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true },
    },
    plugins: {
      "@next/next": nextPlugin,
      "react-hooks": reactHooks,
    },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      ...reactHooks.configs.recommended.rules,
      // Structural ownership rule: raw DB access only inside the data layer.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/server/db/**", "@/server/db/**"],
              message:
                "Use the scoped data layer (src/server/data) — raw DB access is banned outside it.",
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      "src/server/data/**/*.ts",
      "src/server/db/**/*.ts",
      "src/test/**/*.ts",
      "src/**/*.test.ts",
    ],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: ["*.ts", "*.mjs"],
    extends: [...tseslint.configs.recommended],
  },
);
