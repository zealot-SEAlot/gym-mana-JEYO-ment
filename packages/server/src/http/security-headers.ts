// Headers that tell the browser to refuse common attacks (U2, plan step 5).
import type { RequestHandler } from "express";

// The page may load scripts, styles, images, and data only from the gym PC itself. A script slipped
// into a member's name cannot load code from elsewhere or send data out. U4 adds what the member
// photo camera needs
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // 'wasm-unsafe-eval' lets the door scan page start the QR reader the polyfill brings for tablets
  // without a built-in one (KTD4, U22): WebAssembly code loaded from the gym PC itself. It allows
  // no eval() of text and no script from anywhere else. The client is one page for every screen,
  // so every screen gets this line, not only /door
  "script-src 'self' 'wasm-unsafe-eval'",
  // data: pictures too: the door's scan answer carries the member's photo inside it, since the
  // tablet may not open photo routes (U5, R42). A picture can't run code or send anything out
  "img-src 'self' data:",
  "base-uri 'none'",
  "object-src 'none'",
  "form-action 'self'",
  // No other website may show our pages inside a frame and trick staff into clicking
  "frame-ancestors 'none'",
].join("; ");

/** Sent on every response: pages, built files, and the API. */
export const securityHeaders: RequestHandler = (_request, response, next) => {
  response.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  // For one year, the browser opens this address only over HTTPS, even if someone types http://
  response.setHeader("Strict-Transport-Security", "max-age=31536000");
  // The browser trusts our Content-Type and never guesses that a text file is a script
  response.setHeader("X-Content-Type-Options", "nosniff");
  next();
};

/** Sent on API responses: member details and payments must never sit in a browser or proxy cache. */
export const noStore: RequestHandler = (_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
};
