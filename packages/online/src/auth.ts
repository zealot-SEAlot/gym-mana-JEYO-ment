// The owner's sign-in on the hosted service (KTD5, KTD13, U17 step 4). The owner signs in with
// the same name and password as at the gym: the password hash comes from the published copy, so a
// new password set at the gym works online after the next publish, and the sessions it started
// with the old one end. Staff accounts are never published, so staff can't sign in here.
//
// The guessing limit and the sessions work like the gym PC's (packages/server/src/auth), stored
// in the service's own database so a restart doesn't reset them. They are written again here
// because the online package may not import the server's code (KTD16).
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import type { PASSWORD_HASH_METHODS } from "@jeyos/domain";
import bcrypt from "bcryptjs";
import type Database from "better-sqlite3";
import express from "express";
import type { CookieOptions, Request, RequestHandler, Router } from "express";

import { html, page } from "./html.ts";
import type { LiveCopy } from "./restore-latest.ts";

type HashMethod = (typeof PASSWORD_HASH_METHODS)[number];

// null when argon2 isn't installed, as on the gym PC (KTD5)
const argon2 = await import("argon2").catch(() => null);

/** Whether password matches a stored hash, checked with the method that made it, as on the gym PC. */
export async function verifyPassword(
  password: string,
  passwordHash: string,
  passwordHashMethod: HashMethod,
): Promise<boolean> {
  if (passwordHashMethod === "bcrypt") {
    return bcrypt.compare(password, passwordHash);
  }
  if (argon2 === null) {
    throw new Error("The owner's password was hashed with argon2id, but argon2 isn't installed");
  }
  return argon2.verify(passwordHash, password);
}

// Five wrong passwords per sign-in name in 15 minutes, as on the gym PC (KTD5)
const MAX_TRIES = 5;
const WINDOW_MS = 15 * 60_000;

/**
 * Uses up one try for key and returns 0 to go ahead, or the seconds to wait. Counted before the
 * password is checked, so guesses sent all at once can't slip past; clearTries after a right one.
 */
export function takeTry(db: Database.Database, key: string, now: Date): number {
  db.prepare("DELETE FROM rate_limits WHERE window_started_at <= ?").run(
    new Date(now.getTime() - WINDOW_MS).toISOString(),
  );
  const row = db
    .prepare<[string], { failed_attempts: number; window_started_at: string }>(
      "SELECT failed_attempts, window_started_at FROM rate_limits WHERE key = ?",
    )
    .get(key);
  if (row !== undefined && row.failed_attempts >= MAX_TRIES) {
    return Math.ceil((Date.parse(row.window_started_at) + WINDOW_MS - now.getTime()) / 1000);
  }
  db.prepare(
    `INSERT INTO rate_limits (key, failed_attempts, window_started_at) VALUES (?, 1, ?)
     ON CONFLICT (key) DO UPDATE SET failed_attempts = failed_attempts + 1`,
  ).run(key, now.toISOString());
  return 0;
}

export function clearTries(db: Database.Database, key: string): void {
  db.prepare("DELETE FROM rate_limits WHERE key = ?").run(key);
}

interface Owner {
  sign_in_name: string;
  display_name: string;
  password_hash: string;
  password_hash_method: HashMethod;
}

function ownerIn(copy: LiveCopy): Owner | undefined {
  return copy.db?.prepare<[], Owner>("SELECT * FROM owner_account").get();
}

// Which password hash a session was started with, without storing the hash itself
function fingerprint(passwordHash: string): string {
  return createHash("sha256").update(passwordHash).digest("hex");
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A signed-in owner: the CSRF token the sign-out form must send back. */
export interface SignedIn {
  csrfToken: string;
}

/**
 * The session behind a cookie's token, or null when there is none, it sat idle past the owner's
 * timeout (R52), or the newest copy has another owner password hash (KTD13). An ended session's
 * row is deleted, so its cookie can never come back. Every request the owner makes counts as
 * activity: these pages never reload by themselves.
 */
export function findSession(
  db: Database.Database,
  copy: LiveCopy,
  token: string,
  now: Date,
): SignedIn | null {
  const tokenHash = hashToken(token);
  const row = db
    .prepare<
      [string],
      { csrf_token: string; password_fingerprint: string; last_active_at: string }
    >("SELECT csrf_token, password_fingerprint, last_active_at FROM sessions WHERE token_hash = ?")
    .get(tokenHash);
  if (row === undefined) {
    return null;
  }
  const owner = ownerIn(copy);
  const idleMinutes =
    copy.db?.prepare<[], number>("SELECT session_idle_minutes FROM copy_info").pluck().get() ?? 0;
  const idleMs = now.getTime() - Date.parse(row.last_active_at);
  if (
    owner === undefined ||
    fingerprint(owner.password_hash) !== row.password_fingerprint ||
    idleMs > idleMinutes * 60_000
  ) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }
  db.prepare("UPDATE sessions SET last_active_at = ? WHERE token_hash = ?").run(
    now.toISOString(),
    tokenHash,
  );
  return { csrfToken: row.csrf_token };
}

// The __Host- prefix makes the browser refuse the cookie unless it is Secure, for the whole site,
// and set by this service itself. HttpOnly keeps page scripts from reading it
const COOKIE = "__Host-jeyos-online";
const COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "strict",
  path: "/",
};

function readCookie(request: Request): string | undefined {
  for (const pair of request.get("Cookie")?.split(";") ?? []) {
    const [key, value] = pair.trim().split("=");
    if (key === COOKIE) {
      return value;
    }
  }
  return undefined;
}

const signedInByRequest = new WeakMap<Request, SignedIn>();

/** The signed-in owner behind this request, or null. */
export function signedInAs(request: Request): SignedIn | null {
  return signedInByRequest.get(request) ?? null;
}

/** Mounted before every route, so each can ask signedInAs(request). */
export function loadSession(db: Database.Database, copy: LiveCopy): RequestHandler {
  return (request, _response, next) => {
    const token = readCookie(request);
    const signedIn = token === undefined ? null : findSession(db, copy, token, new Date());
    if (signedIn !== null) {
      signedInByRequest.set(request, signedIn);
    }
    next();
  };
}

/** The only guard a view needs: the signed-in owner, or the sign-in page. */
export const ownerOnly: RequestHandler = (request, response, next) => {
  if (signedInAs(request) === null) {
    response.redirect(303, "/sign-in");
    return;
  }
  next();
};

function sameToken(sent: string, expected: string): boolean {
  const a = Buffer.from(sent);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function signInPage(message: string | null): string {
  return page(
    "Sign in",
    html`<h1>Jeyo's Hardhit: owner sign-in</h1>
      ${message === null ? "" : html`<p class="error" role="alert">${message}</p>`}
      <form method="post" action="/sign-in">
        <label>Sign-in name <input name="signInName" autocomplete="username" required /></label>
        <label
          >Password <input name="password" type="password" autocomplete="current-password" required
        /></label>
        <button type="submit">Sign in</button>
      </form>`,
  );
}

/** GET and POST /sign-in, and POST /sign-out. Signing in and out change no gym data. */
export function authRouter(db: Database.Database, copy: LiveCopy): Router {
  const router = express.Router();
  router.use(express.urlencoded({ extended: false, limit: "2kb" }));

  router.get("/sign-in", (_request, response) => {
    response.send(signInPage(null));
  });

  router.post("/sign-in", async (request, response) => {
    const body = request.body as Record<string, unknown> | undefined;
    const signInName = typeof body?.["signInName"] === "string" ? body["signInName"] : "";
    const password = typeof body?.["password"] === "string" ? body["password"] : "";
    const owner = ownerIn(copy);
    if (owner === undefined) {
      response.status(503).send(signInPage("No copy from the gym has arrived yet. Try later."));
      return;
    }

    const limitKey = `sign-in:${signInName.toLowerCase()}`;
    const waitSeconds = takeTry(db, limitKey, new Date());
    if (waitSeconds > 0) {
      response.set("Retry-After", String(waitSeconds));
      response
        .status(429)
        .send(signInPage("Too many wrong tries. Wait 15 minutes, then try again."));
      return;
    }
    // Checked against the owner's hash whatever name was typed, so a wrong name takes as long as
    // a wrong password and can't reveal the owner's sign-in name
    const correct = await verifyPassword(password, owner.password_hash, owner.password_hash_method);
    if (!correct || signInName.toLowerCase() !== owner.sign_in_name.toLowerCase()) {
      response.status(401).send(signInPage("Wrong sign-in name or password."));
      return;
    }
    clearTries(db, limitKey);

    const old = readCookie(request);
    if (old !== undefined) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(old));
    }
    const token = randomBytes(32).toString("base64url");
    const now = new Date().toISOString();
    db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?)").run(
      hashToken(token),
      randomBytes(32).toString("base64url"),
      fingerprint(owner.password_hash),
      now,
      now,
    );
    response.cookie(COOKIE, token, COOKIE_OPTIONS);
    response.redirect(303, "/");
  });

  // The form carries the session's CSRF token, so another website can't sign the owner out
  router.post("/sign-out", (request, response) => {
    const signedIn = signedInAs(request);
    const body = request.body as Record<string, unknown> | undefined;
    const sent = typeof body?.["csrf"] === "string" ? body["csrf"] : "";
    if (signedIn !== null && !sameToken(sent, signedIn.csrfToken)) {
      response
        .status(403)
        .send(page("Not signed out", html`<p>Reload the page and try again.</p>`));
      return;
    }
    const token = readCookie(request);
    if (token !== undefined) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
    }
    response.clearCookie(COOKIE, COOKIE_OPTIONS);
    response.redirect(303, "/sign-in");
  });

  return router;
}
