import { NextResponse, type NextRequest } from "next/server";

/**
 * Single source of security headers. The CSP is nonce-based: Next picks the
 * nonce up from the request headers and applies it to its own scripts; our
 * inline theme script reads it via headers(). Dev-only relaxations (eval for
 * React refresh, ws: for HMR) never ship to production.
 */
export function middleware(request: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  // Browser uploads/playback go directly to the storage origin, never proxied
  // through Next.js. Only this one configured origin is allowed.
  const storageOrigin = (() => {
    try {
      return new URL(process.env.S3_PUBLIC_ENDPOINT ?? "http://localhost:9000")
        .origin;
    } catch {
      return "http://localhost:9000";
    }
  })();

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Tailwind/Next inject inline style attributes; styles carry no script risk.
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob:",
    `connect-src 'self' ${storageOrigin}${isDev ? " ws: wss:" : ""}`,
    `media-src 'self' blob: ${storageOrigin}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set(
    "Strict-Transport-Security",
    "max-age=63072000; includeSubDomains",
  );
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set(
    "Permissions-Policy",
    "camera=(self), microphone=(self), geolocation=(), payment=()",
  );
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icons/|fonts/|sw.js|manifest.webmanifest).*)",
  ],
};
