// Signing in on the hosted service (KTD5, KTD13, U17 step 4, U18). The owner signs in with the
// same name and password as at the gym, and a member with their member number and the password
// they set at the desk (R37). The password hashes come from the published copy, so a new password
// set at the gym works online after the next publish, and the sessions started with the old one
// end. Staff accounts are never published, so staff can't sign in here.
//
// The guessing limit and the sessions work like the gym PC's (packages/server/src/auth), stored
// in the service's own database so a restart doesn't reset them. They are written again here
// because the online package may not import the server's code (KTD16).
import { createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

import { DOOR_CODE_WRAP } from "@jeyos/domain";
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
    throw new Error("This password was hashed with argon2id, but argon2 isn't installed");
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

/** A member's online login as the copy holds it (published-copy.ts). */
export interface MemberLogin {
  member_id: number;
  password_hash: string;
  password_hash_method: HashMethod;
  wrap_salt: string;
  wrapped_code: string;
}

function memberLoginIn(copy: LiveCopy, memberId: number): MemberLogin | undefined {
  return copy.db
    ?.prepare<[number], MemberLogin>("SELECT * FROM member_logins WHERE member_id = ?")
    .get(memberId);
}

/**
 * The member's door code, opened with the password they typed (DOOR_CODE_WRAP), or null when it
 * doesn't open. The same scrypt key the gym PC worked out; its first half opens the code. The
 * member's number is checked along with it, so a locked code moved to another row won't open.
 */
export async function unwrapDoorCode(login: MemberLogin, password: string): Promise<string | null> {
  const { keyBytes, nonceBytes, tagBytes } = DOOR_CODE_WRAP;
  const key = await new Promise<Buffer>((resolve, reject) => {
    const salt = Buffer.from(login.wrap_salt, "base64");
    scrypt(password, salt, 2 * keyBytes, DOOR_CODE_WRAP.scrypt, (error, derived) => {
      if (error === null) {
        resolve(derived);
      } else {
        reject(error);
      }
    });
  });
  const locked = Buffer.from(login.wrapped_code, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key.subarray(0, keyBytes),
    locked.subarray(0, nonceBytes),
  );
  decipher.setAAD(Buffer.from(String(login.member_id)));
  decipher.setAuthTag(locked.subarray(nonceBytes, nonceBytes + tagBytes));
  try {
    return Buffer.concat([
      decipher.update(locked.subarray(nonceBytes + tagBytes)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

// Which password hash a session was started with, without storing the hash itself. A member's
// also covers their locked door code, which changes only with a new code or password
function fingerprint(...parts: string[]): string {
  return createHash("sha256").update(parts.join("\n")).digest("hex");
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Each signed-in member's door code, by session token hash. Only in memory, never in the
 * service's database or logs (U18 step 4): a restart forgets them, and the member signs in again.
 * ponytail: a session nobody ends or comes back to keeps its entry until the service restarts,
 * a few bytes each; sweep idle entries if the host ever runs for months on end
 */
export type DoorCodes = Map<string, string>;

/** Someone signed in: the CSRF token the sign-out form must send back, and who they are. */
export interface SignedIn {
  csrfToken: string;
  // null for the owner
  memberId: number | null;
  // The member's door code from memory, or null for the owner
  doorCode: string | null;
}

/**
 * The session behind a cookie's token, or null when there is none, it sat idle past the owner's
 * timeout (R52), or the newest copy has another password hash, or for a member another door code
 * (KTD13). A member's session also ends when the service has forgotten their code. An ended
 * session's row is deleted, so its cookie can never come back. Every request counts as activity:
 * these pages never reload by themselves.
 */
export function findSession(
  db: Database.Database,
  copy: LiveCopy,
  doorCodes: DoorCodes,
  token: string,
  now: Date,
): SignedIn | null {
  const tokenHash = hashToken(token);
  const row = db
    .prepare<
      [string],
      {
        csrf_token: string;
        password_fingerprint: string;
        last_active_at: string;
        member_id: number | null;
      }
    >(
      "SELECT csrf_token, password_fingerprint, last_active_at, member_id FROM sessions WHERE token_hash = ?",
    )
    .get(tokenHash);
  if (row === undefined) {
    return null;
  }
  const idleMinutes =
    copy.db?.prepare<[], number>("SELECT session_idle_minutes FROM copy_info").pluck().get() ?? 0;
  const idleMs = now.getTime() - Date.parse(row.last_active_at);
  const owner = row.member_id === null ? ownerIn(copy) : undefined;
  const login = row.member_id === null ? undefined : memberLoginIn(copy, row.member_id);
  const current =
    owner !== undefined
      ? fingerprint(owner.password_hash)
      : login !== undefined
        ? fingerprint(login.password_hash, login.wrapped_code)
        : null;
  const doorCode = doorCodes.get(tokenHash) ?? null;
  if (
    current !== row.password_fingerprint ||
    idleMs > idleMinutes * 60_000 ||
    (row.member_id !== null && doorCode === null)
  ) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    doorCodes.delete(tokenHash);
    return null;
  }
  db.prepare("UPDATE sessions SET last_active_at = ? WHERE token_hash = ?").run(
    now.toISOString(),
    tokenHash,
  );
  return { csrfToken: row.csrf_token, memberId: row.member_id, doorCode };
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

/** The signed-in owner or member behind this request, or null. */
export function signedInAs(request: Request): SignedIn | null {
  return signedInByRequest.get(request) ?? null;
}

/** Mounted before every route, so each can ask signedInAs(request). */
export function loadSession(
  db: Database.Database,
  copy: LiveCopy,
  doorCodes: DoorCodes,
): RequestHandler {
  return (request, _response, next) => {
    const token = readCookie(request);
    const signedIn =
      token === undefined ? null : findSession(db, copy, doorCodes, token, new Date());
    if (signedIn !== null) {
      signedInByRequest.set(request, signedIn);
    }
    next();
  };
}

/** The guard on the owner's view: the signed-in owner, or the right sign-in page. */
export const ownerOnly: RequestHandler = (request, response, next) => {
  const signedIn = signedInAs(request);
  if (signedIn?.memberId !== null) {
    // A member goes to their own page, never the owner's (R43)
    response.redirect(303, signedIn === null ? "/sign-in" : "/member");
    return;
  }
  next();
};

/** The guard on a member's own page: a signed-in member, or the member sign-in page. */
export const memberOnly: RequestHandler = (request, response, next) => {
  if (typeof signedInAs(request)?.memberId !== "number") {
    response.redirect(303, "/member/sign-in");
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
      </form>
      <p><a href="/member/sign-in">Members sign in here</a></p>`,
  );
}

function memberSignInPage(message: string | null): string {
  return page(
    "Member sign-in",
    html`<h1>Jeyo's Hardhit: member sign-in</h1>
      ${message === null ? "" : html`<p class="error" role="alert">${message}</p>`}
      <form method="post" action="/member/sign-in">
        <label
          >Member number
          <input name="memberNumber" inputmode="numeric" autocomplete="username" required
        /></label>
        <label
          >Password <input name="password" type="password" autocomplete="current-password" required
        /></label>
        <button type="submit">Sign in</button>
      </form>
      <p>
        No password yet, or forgot it? Ask at the desk for a code, and set a new password on the
        gym's device there.
      </p>`,
  );
}

function formValue(request: Request, name: string): string {
  const body = request.body as Record<string, unknown> | undefined;
  const value = body?.[name];
  return typeof value === "string" ? value : "";
}

// A session's row for this browser, replacing any it had. memberId null is the owner's
function startSession(
  db: Database.Database,
  request: Request,
  memberId: number | null,
  passwordFingerprint: string,
): string {
  const old = readCookie(request);
  if (old !== undefined) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(old));
  }
  const token = randomBytes(32).toString("base64url");
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO sessions (token_hash, csrf_token, password_fingerprint, created_at, last_active_at, member_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    hashToken(token),
    randomBytes(32).toString("base64url"),
    passwordFingerprint,
    now,
    now,
    memberId,
  );
  return token;
}

/**
 * GET and POST /sign-in and /member/sign-in, and POST /sign-out. Signing in and out change no
 * gym data.
 */
export function authRouter(db: Database.Database, copy: LiveCopy, doorCodes: DoorCodes): Router {
  const router = express.Router();
  router.use(express.urlencoded({ extended: false, limit: "2kb" }));

  router.get("/sign-in", (_request, response) => {
    response.send(signInPage(null));
  });

  router.post("/sign-in", async (request, response) => {
    const signInName = formValue(request, "signInName");
    const password = formValue(request, "password");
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

    const token = startSession(db, request, null, fingerprint(owner.password_hash));
    response.cookie(COOKIE, token, COOKIE_OPTIONS);
    response.redirect(303, "/");
  });

  router.get("/member/sign-in", (_request, response) => {
    response.send(memberSignInPage(null));
  });

  // A member's sign-in (R37, U18 step 4). Their door code is opened here, with the password they
  // typed, and kept only in memory for this session
  router.post("/member/sign-in", async (request, response) => {
    const typedNumber = formValue(request, "memberNumber").trim();
    const password = formValue(request, "password");
    const owner = ownerIn(copy);
    if (owner === undefined) {
      response
        .status(503)
        .send(memberSignInPage("No copy from the gym has arrived yet. Try later."));
      return;
    }

    // Five wrong passwords per member number in 15 minutes (KTD5). Counted on the number itself,
    // so 7, 07, and 007 share one count, and anything that isn't a number shares another
    const memberId = /^\d{1,9}$/.test(typedNumber) ? Number(typedNumber) : null;
    const limitKey = `member-sign-in:${memberId === null ? "invalid" : String(memberId)}`;
    const waitSeconds = takeTry(db, limitKey, new Date());
    if (waitSeconds > 0) {
      response.set("Retry-After", String(waitSeconds));
      response
        .status(429)
        .send(memberSignInPage("Too many wrong tries. Wait 15 minutes, then try again."));
      return;
    }
    const login = memberId === null ? undefined : memberLoginIn(copy, memberId);
    // A number with no login is checked against the owner's hash instead, so it takes as long
    // as a wrong password and can't reveal which members have a login
    const correct = await verifyPassword(
      password,
      login?.password_hash ?? owner.password_hash,
      login?.password_hash_method ?? owner.password_hash_method,
    );
    if (!correct || login === undefined) {
      response.status(401).send(memberSignInPage("Wrong member number or password."));
      return;
    }
    clearTries(db, limitKey);
    const doorCode = await unwrapDoorCode(login, password);
    if (doorCode === null) {
      // The copy's locked code doesn't match the password: only a damaged or meddled-with copy
      response
        .status(409)
        .send(memberSignInPage("Your door code couldn't be opened. Ask at the desk for help."));
      return;
    }

    const token = startSession(
      db,
      request,
      login.member_id,
      fingerprint(login.password_hash, login.wrapped_code),
    );
    doorCodes.set(hashToken(token), doorCode);
    response.cookie(COOKIE, token, COOKIE_OPTIONS);
    response.redirect(303, "/member");
  });

  // The form carries the session's CSRF token, so another website can't sign anyone out
  router.post("/sign-out", (request, response) => {
    const signedIn = signedInAs(request);
    if (signedIn !== null && !sameToken(formValue(request, "csrf"), signedIn.csrfToken)) {
      response
        .status(403)
        .send(page("Not signed out", html`<p>Reload the page and try again.</p>`));
      return;
    }
    const token = readCookie(request);
    if (token !== undefined) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
      doorCodes.delete(hashToken(token));
    }
    response.clearCookie(COOKIE, COOKIE_OPTIONS);
    response.redirect(303, typeof signedIn?.memberId === "number" ? "/member/sign-in" : "/sign-in");
  });

  return router;
}
