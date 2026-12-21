import tseslint from "typescript-eslint";
import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  {
    ignores: [
      "**/.next/**",
      "**/node_modules/**",
      "**/.venv/**",
      "**/next-env.d.ts",
      "**/dist/**",
    ],
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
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
      "@next/next/no-html-link-for-pages": ["error", "apps/web/src/app"],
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
      "apps/web/src/server/data/**/*.ts",
      "apps/web/src/server/db/**/*.ts",
      "apps/web/src/test/**/*.ts",
      "apps/web/src/**/*.test.ts",
    ],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: ["packages/ui/src/**/*.{ts,tsx}"],
    extends: [...tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true },
    },
    plugins: { "react-hooks": reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    files: ["**/*.ts", "**/*.mjs"],
    ignores: ["apps/web/src/**", "packages/ui/src/**"],
    extends: [...tseslint.configs.recommended],
  },
);
