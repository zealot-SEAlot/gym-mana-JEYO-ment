// The hosted service's web app (KTD13, U17): the owner's sign-in and the owner's view from home.
// It has no write routes at all: signing in and out are the only POSTs, and they touch only the
// service's own sessions. The published copy is opened read-only, so even a bug can't change it.
import type Database from "better-sqlite3";
import express from "express";
import type { ErrorRequestHandler, Express, RequestHandler } from "express";

import { authRouter, loadSession, ownerOnly, signedInAs } from "./auth.ts";
import { STYLE_HASH } from "./html.ts";
import { ownerPage } from "./owner-views.ts";
import type { LiveCopy } from "./restore-latest.ts";

// Like the gym PC's (packages/server/src/http/security-headers.ts), but stricter: these pages run
// no script at all, load nothing from anywhere, and allow only their one style by its hash
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  `style-src '${STYLE_HASH}'`,
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders: RequestHandler = (_request, response, next) => {
  response.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  response.setHeader("Strict-Transport-Security", "max-age=31536000");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  // Every page holds the gym's figures or a sign-in form, so none may sit in a cache
  response.setHeader("Cache-Control", "no-store");
  next();
};

// Never send an error's message, which may hold file paths, to the browser
const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  const status: unknown = (error as { status?: unknown }).status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    response.status(status).send("Bad request");
    return;
  }
  console.error(error);
  response.status(500).send("Something went wrong");
};

/** Builds the app on the service's own database and the live published copy. */
export function createOnlineApp(onlineDb: Database.Database, copy: LiveCopy): Express {
  const app = express();
  app.disable("x-powered-by");
  // The host's proxy ends HTTPS, so Express never sees the owner's own address. Nothing here
  // uses it: sign-in limits count per sign-in name (KTD5)
  app.use(securityHeaders);
  app.use(loadSession(onlineDb, copy));
  app.use(authRouter(onlineDb, copy));

  // Owner only. U18 adds the member's own view next to it (R43)
  app.get("/", ownerOnly, (request, response) => {
    response.send(ownerPage(copy, signedInAs(request)!.csrfToken, new Date()));
  });

  // Anything else, every PUT, PATCH, and DELETE included, is not found: no route changes data
  app.use((_request, response) => {
    response.status(404).send("Not found");
  });
  app.use(errorHandler);
  return app;
}
