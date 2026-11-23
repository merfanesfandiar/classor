import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The root AGENTS.md is the single source of truth; Next's generated one would compete with it.
  agentRules: false,
  transpilePackages: ["@classor/ui"],
  // Security headers (incl. nonce CSP) live in src/middleware.ts — one place, every response.
};

export default config;
