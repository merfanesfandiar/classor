import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The root AGENTS.md is the single source of truth; Next's generated one would compete with it.
  agentRules: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          // Recording is a core feature; camera/microphone stay same-origin only.
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=()",
          },
        ],
      },
    ];
  },
};

// A strict nonce-based Content-Security-Policy ships with the auth phase,
// when inline-script usage is known (see AGENTS.md security rules).

export default config;
