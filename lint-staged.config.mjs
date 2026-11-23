export default {
  "*.{ts,tsx,css,json,md,yaml,yml}": "prettier --write",
  "{apps/web,packages/ui}/**/*.{ts,tsx}": "eslint --fix",
  "apps/processing/**/*.py": () =>
    "uv run --directory apps/processing ruff check --fix . && uv run --directory apps/processing ruff format .",
};
