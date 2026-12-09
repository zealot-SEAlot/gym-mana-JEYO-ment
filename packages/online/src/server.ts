// The hosted service's web app (KTD13, U17, U18): the owner's sign-in and view from home, and each
// member's sign-in and own page. It has no write routes at all: signing in and out are the only
// POSTs, and they touch only the service's own sessions. The published copy is opened read-only,
// so even a bug can't change it.
import type Database from "better-sqlite3";
import express from "express";
import type { ErrorRequestHandler, Express, RequestHandler } from "express";

import { authRouter, loadSession, memberOnly, ownerOnly, signedInAs } from "./auth.ts";
import type { DoorCodes } from "./auth.ts";
import { STYLE_HASH } from "./html.ts";
import { memberPage } from "./member-views.ts";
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
  // uses it: sign-in limits count per sign-in name or member number (KTD5)
  app.use(securityHeaders);
  // Signed-in members' door codes, in this process's memory only (auth.ts)
  const doorCodes: DoorCodes = new Map();
  app.use(loadSession(onlineDb, copy, doorCodes));
  app.use(authRouter(onlineDb, copy, doorCodes));

  // The owner's view, and each member's own page (R43): neither can open the other's
  app.get("/", ownerOnly, (request, response) => {
    response.send(ownerPage(copy, signedInAs(request)!.csrfToken, new Date()));
  });
  app.get("/member", memberOnly, (request, response) => {
    const { memberId, doorCode, csrfToken } = signedInAs(request)!;
    response.send(
      memberPage(copy, { memberId: memberId!, doorCode: doorCode!, csrfToken }, new Date()),
    );
  });

  // Anything else, every PUT, PATCH, and DELETE included, is not found: no route changes data
  app.use((_request, response) => {
    response.status(404).send("Not found");
  });
  app.use(errorHandler);
  return app;
}
