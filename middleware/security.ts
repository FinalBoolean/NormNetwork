import type { RequestHandler } from "express";

/**
 * Security headers for every response (what the `helmet` package would set,
 * written out so each one is easy to read and change).
 *
 * Content-Security-Policy: pages only run the bundled script from this site.
 * The page data is a JSON <script> block, which browsers never execute, so it
 * needs no exception. Development adds what Vite's hot reload needs.
 */
export function securityHeaders({ production }: { production: boolean }): RequestHandler {
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    production ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'",
    // React style={{...}} attributes, and the Inter font from Google Fonts.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    // Profile pictures may be any https image URL a student pasted.
    "img-src 'self' data: https:",
    production ? "connect-src 'self'" : "connect-src 'self' ws: wss:",
    ...(production ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const headers: Record<string, string> = {
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  };
  // Browsers remember HSTS, so only send it where the site is always HTTPS.
  if (production) headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";

  return (_req, res, next) => {
    res.set(headers);
    next();
  };
}
