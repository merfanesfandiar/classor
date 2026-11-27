export default {
  "*.{ts,tsx,css,json,md,yaml,yml}": "prettier --write",
  "{apps/web,packages/ui}/**/*.{ts,tsx}": "eslint --fix",
};
