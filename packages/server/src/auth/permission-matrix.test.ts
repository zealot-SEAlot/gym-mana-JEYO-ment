// The permission matrix (KTD6, U3 plan step 5). It finds every route in the real app, checks
// that each one declares exactly the access written in EXPECTED below, and then calls every route
// as every kind of requester to prove the guard lets in exactly those and no one else.
// A new route fails this test until someone adds it to EXPECTED, so every access decision is
// written down here, where a reviewer sees it.
// U18 added members as a requester.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { devices } from "@jeyos/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { openTestDatabase } from "../db/test-database.ts";
import type { Access } from "./guard.ts";
import { listRoutes } from "./guard.ts";
import { hashToken, randomToken, startSession } from "./sessions.ts";

// Who may call each route. Change a line here only on purpose, and say why in the pull request
const EXPECTED: Record<string, Access[]> = {
  "POST /api/auth/sign-in": ["anyone"],
  "POST /api/auth/sign-out": ["anyone"],
  "GET /api/auth/session": ["anyone"],
  "POST /api/setup": ["anyone"],
  "POST /api/setup/recover": ["anyone"],
  // Managing accounts is the owner's alone (R4)
  "GET /api/staff": ["owner"],
  "POST /api/staff": ["owner"],
  "PATCH /api/staff/:id": ["owner"],
  "POST /api/staff/:id/password": ["owner"],
  // Pairing and revoking door tablets is the owner's alone (R51)
  "POST /api/devices/pairing-code": ["owner"],
  "GET /api/devices": ["owner"],
  "DELETE /api/devices/:id": ["owner"],
  // The tablet has no login yet when it pairs; the code is the proof
  "POST /api/devices/pair": ["anyone"],
  // The tablet's own check that it is still paired
  "GET /api/devices/this": ["door"],
  // Member details are for the desk: never the door tablet (R42, R54) or a signed-out request
  "POST /api/members": ["owner", "staff"],
  // Check-in by name (R16), and the member list with each status color (R10, R12)
  "GET /api/members": ["owner", "staff"],
  "GET /api/members/:id": ["owner", "staff"],
  // Staff fix contact details; the route itself refuses a new name from staff (R59)
  "PATCH /api/members/:id": ["owner", "staff"],
  "GET /api/members/:id/qr.svg": ["owner", "staff"],
  // Faces too: the door gets a photo only inside its own scan answer (U5)
  "POST /api/members/:id/photo": ["owner", "staff"],
  "GET /api/members/:id/photo": ["owner", "staff"],
  // A member's change of mind about the backup, told at the desk (R8)
  "POST /api/members/:id/consents": ["owner", "staff"],
  // A lost or shared card is replaced at the desk (R9)
  "POST /api/members/:id/code": ["owner", "staff"],
  // Every card stops working at once, and erasure can't be undone: the owner's alone (R9, R62)
  "POST /api/members/codes": ["owner"],
  "POST /api/members/:id/erasure": ["owner"],
  // Making a member active without a payment is the owner's alone (R4, R44)
  "POST /api/members/:id/carried-over-expiry": ["owner"],
  // Staff give a member a one-time code at the desk for their online login (R37)
  "POST /api/member-login/codes": ["owner", "staff"],
  // Members have no session here; the desk code is the proof, like a tablet's pairing code (KTD3)
  "POST /api/member-login/password": ["anyone"],
  // Checking the go-live import against the paper is the owner's, like entering the dates (U21)
  "GET /api/members/import-reconciliation": ["owner"],
  // The desk checks the day's takings; the door tablet never sees money (R27, R42)
  "GET /api/payments": ["owner", "staff"],
  // Receipt photos show a customer's name and phone number; the door tablet never sees one (R42, R64)
  "POST /api/payments/:id/receipt": ["owner", "staff"],
  "GET /api/payments/:id/receipt": ["owner", "staff"],
  // How long receipt photos are kept: a smaller number deletes them, so it is the owner's (KTD18)
  "GET /api/payments/receipt-retention": ["owner"],
  "PATCH /api/payments/receipt-retention": ["owner"],
  // The tablet sends a day-pass request and reads only its own answer (R42, R65); the answers, the
  // list, and the receipt are the desk's (R66)
  "GET /api/approvals/day-passes/price": ["door"],
  "POST /api/approvals/day-passes": ["door"],
  "GET /api/approvals/day-passes/:id": ["door"],
  "GET /api/approvals/day-passes/:id/qr.svg": ["door"],
  "GET /api/approvals": ["owner", "staff"],
  "GET /api/approvals/:id/receipt": ["owner", "staff"],
  "POST /api/approvals/:id/approve": ["owner", "staff"],
  "POST /api/approvals/:id/reject": ["owner", "staff"],
  // Besides its requests, the one route the door tablet may write to (R42, R54); staff check in at the desk instead
  "POST /api/check-ins/scan": ["door"],
  // Check-in by name and "Check in anyway" are the desk's (R16)
  "POST /api/check-ins": ["owner", "staff"],
  "POST /api/check-ins/overrides": ["owner", "staff"],
  // Selling a walk-in's day pass takes money, so it is the desk's (R19); the door only scans it
  "POST /api/day-passes": ["owner", "staff"],
  "GET /api/day-passes/:id/qr.svg": ["owner", "staff"],
  // Door results show names and faces: signed-in desk sessions only, never the tablet (KTD10)
  "GET /api/desk-feed": ["owner", "staff"],
  "GET /api/desk-feed/today": ["owner", "staff"],
  // Staff read plans and the day-pass price to take payments; changing them is the owner's alone (R4, R6)
  "GET /api/plans": ["owner", "staff"],
  "POST /api/plans": ["owner"],
  "PATCH /api/plans/:id": ["owner"],
  "GET /api/plans/day-pass-price": ["owner", "staff"],
  "PATCH /api/plans/day-pass-price": ["owner"],
  // Staff take renewals at the desk; the owner voids them under /api/corrections (U12), and
  // back-entries come with U13 (KTD19)
  "POST /api/renewals": ["owner", "staff"],
  // The desk rings up sales; the door tablet never sees money (R27, R42)
  "GET /api/sales/catalog": ["owner", "staff"],
  "POST /api/sales": ["owner", "staff"],
  // The product list, restocks with what the gym paid, and stock corrections are the owner's
  // alone (R4, R22, R26, R63): staff can't change a price or hide a missing item
  "POST /api/sales/products": ["owner"],
  "PATCH /api/sales/products/:id": ["owner"],
  "POST /api/sales/add-ons": ["owner"],
  "PATCH /api/sales/add-ons/:id": ["owner"],
  "GET /api/sales/restocks": ["owner"],
  "POST /api/sales/restocks": ["owner"],
  "POST /api/sales/stock-corrections": ["owner"],
  // Staff track walk-in payments with the daily report (R21); the door tablet never sees money
  "GET /api/reports/daily": ["owner", "staff"],
  // The desk prints the member list for a power cut and reads when to (R45); the closing time
  // itself is the owner's (R4, KTD18)
  "GET /api/outage/closing-list": ["owner", "staff"],
  "GET /api/outage/closing-time": ["owner", "staff"],
  "PATCH /api/outage/closing-time": ["owner"],
  // Both type in the paper log (R46). How far back each may go is the entry context's rule, not
  // the guard's: staff 24 hours, the owner any time (R48, AE13)
  "POST /api/outage/check-ins": ["owner", "staff"],
  "POST /api/outage/renewals/preview": ["owner", "staff"],
  "POST /api/outage/renewals": ["owner", "staff"],
  "POST /api/outage/day-passes": ["owner", "staff"],
  "POST /api/outage/sales": ["owner", "staff"],
  // Voids and corrections are the owner's alone (R4, R41): staff can't undo a sale to hide
  // missing cash, or change how a payment was made
  "GET /api/corrections": ["owner"],
  "POST /api/corrections/check-ins/:id/void": ["owner"],
  "POST /api/corrections/payments/:id/void": ["owner"],
  "POST /api/corrections/sales/:id/void": ["owner"],
  "POST /api/corrections/day-passes/:id/void": ["owner"],
  "POST /api/corrections/restocks/:id/void": ["owner"],
  "POST /api/corrections/carried-over-expiries/:id/void": ["owner"],
  "PATCH /api/corrections/payments/:id": ["owner"],
  // Where the data lives, the certificate, and the member totals are the owner's alone (U20)
  "GET /api/system-status": ["owner"],
  // Which members may not renew and how the shelf sells, and the numbers behind both, are the
  // owner's alone (R4, R30, R31, KTD12). Staff screens show no demo data, so only the owner's
  // banner asks whether demo mode is on (R33)
  "GET /api/insights": ["owner"],
  "GET /api/insights/demo-mode": ["owner"],
  "PATCH /api/insights/rules": ["owner"],
  // Confirming the PC's clock reopens saving after a clock reset, so it is the owner's alone (KTD7)
  "GET /api/clock": ["owner"],
  "POST /api/clock/confirm": ["owner"],
  "GET /{*path}": ["anyone"],
};

// The test database already has the owner as account 1 (test-database.ts); this adds staff as 2
const ACCOUNT_IDS = { owner: 1, staff: 2 } as const;
// A member is let in only where anyone is: the only one of those for members is setting their
// password with a desk code (U18). The rest are sign-in, setup, pairing, and the client page
type Requester = keyof typeof ACCOUNT_IDS | "door" | "member" | "signedOut";
const REQUESTERS: Requester[] = ["owner", "staff", "door", "member", "signedOut"];

// The answers only the guard gives. Any other answer, even an error, means the guard let it through
const GUARD_REFUSALS = new Set(["signed_out", "not_allowed"]);

// Built when the file loads, so it.each below can list the routes as separate tests
const folder = mkdtempSync(join(tmpdir(), "jeyos-matrix-test-"));
writeFileSync(join(folder, "index.html"), "<title>client page</title>");
const { sqlite, db, localOnlyDb } = openTestDatabase();
sqlite.exec(
  "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
);
const app = createApp({
  clientDir: folder,
  setupSecretFile: join(folder, "setup-secret.txt"),
  db,
  localOnlyDb,
  photosDir: join(folder, "photos"),
  dataDir: folder,
  certFile: join(folder, "server.crt"),
  updateCopiesDir: join(folder, "update-copies"),
});
const routes = listRoutes(app);

// Every route, called by every requester
const cells = routes.flatMap((route) =>
  REQUESTERS.map((requester) => {
    const allowed = route.access!.includes("anyone") || route.access!.includes(requester as Access);
    return { ...route, requester, allowed, verdict: allowed ? "allowed" : "refused" };
  }),
);

describe("permission matrix", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = app.listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((done) => server.close(done));
    sqlite.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it("finds exactly the routes in EXPECTED, each with its expected access", () => {
    const found = Object.fromEntries(
      routes.map((route) => [`${route.method} ${route.path}`, route.access]),
    );

    expect(found).toEqual(EXPECTED);
  });

  it.each(cells)(
    "$requester: $method $path is $verdict",
    async ({ method, path, requester, allowed }) => {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      // A new session or tablet for each call, so a call to sign-out or revoke can't sign out the
      // calls after it. The CSRF token is sent too, so the CSRF check can't refuse what the guard
      // would allow
      if (requester === "door") {
        const token = randomToken();
        const csrfToken = randomToken();
        db.insert(devices)
          .values({ tokenHash: hashToken(token), csrfToken, pairedAt: new Date().toISOString() })
          .run();
        headers.Cookie = `__Host-jeyos-device=${token}`;
        headers["X-CSRF-Token"] = csrfToken;
      } else if (requester === "member") {
        // A member has no session on the gym PC (KTD3, U18). The most a member's browser could
        // send is the hosted service's cookie, which means nothing here
        headers.Cookie = `__Host-jeyos-online=${randomToken()}`;
      } else if (requester !== "signedOut") {
        const { token, csrfToken } = startSession(db, ACCOUNT_IDS[requester], new Date());
        headers.Cookie = `__Host-jeyos-session=${token}`;
        headers["X-CSRF-Token"] = csrfToken;
      }
      // Route parameters get a made-up value: the guard runs before anything looks them up
      const url = baseUrl + path.replace(/:\w+/g, "1").replace("{*path}", "any/screen");

      const response = await fetch(url, {
        method,
        headers,
        body: method === "GET" ? undefined : "{}",
      });
      // The desk feed answers with a stream that stays open, so the guard let it through. Hanging
      // up ends it on the server too
      if (response.headers.get("Content-Type")?.startsWith("text/event-stream") === true) {
        await response.body?.cancel();
        expect(allowed).toBe(true);
        return;
      }
      // The client page answers with HTML, every /api route with JSON
      const text = await response.text();
      const body = (text.startsWith("{") ? JSON.parse(text) : {}) as { error?: string };

      expect(GUARD_REFUSALS.has(body.error ?? "")).toBe(!allowed);
    },
  );
});
