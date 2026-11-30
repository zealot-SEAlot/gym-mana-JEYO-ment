// The power-cut routes through real HTTP. Who may call each is the permission matrix's job, and
// the dating and refusal rules are in back-entry.service.test.ts; these prove the wiring: the
// server's own clock, the paper time read as Manila time, and the answers the screens read.
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { CONSENT_TEXT, manilaDate, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { startSession } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { registerMember } from "../members/members.service.ts";
import { addPlan } from "../plans/plans.service.ts";
import { addProduct } from "../sales/products.service.ts";

const OWNER = { accountId: 1, displayName: "Jeyo" };
const CASH = { method: "cash", referenceNumber: null };

// A Manila wall-clock time some minutes before now, the way the date-and-time box sends it
function minutesAgo(minutes: number): string {
  const text = new Date(Date.now() - minutes * 60_000 + 8 * 60 * 60_000).toISOString();
  return text.slice(0, 16);
}

describe("outage routes", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let server: Server;
  let baseUrl: string;
  let signedIn: { owner: Record<string, string>; staff: Record<string, string> };
  let memberId: number;

  beforeEach(async () => {
    const opened = openTestDatabase();
    ({ sqlite, db: gym } = opened);
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    const form = registerMemberSchema.parse({
      name: "Ana Cruz",
      phone: "09171234567",
      email: "",
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup: true,
      reminders: false,
    });
    const registered = new Date(Date.now() - 3 * 24 * 60 * 60_000);
    memberId = registerMember(gym, opened.localOnlyDb, form, OWNER, registered).id;
    carryOverExpiry(gym, memberId, "2099-12-31", OWNER, registered);
    addPlan(gym, { name: "Monthly", price: "800", length: 1, lengthUnit: "month" });
    addProduct(gym, {
      name: "Energy drink",
      kind: "sealed",
      price: "45",
      lowStockLevel: 5,
      takesAddOns: false,
      needsMember: false,
    });
    server = createApp({
      clientDir: "no-client",
      setupSecretFile: "no-secret",
      db: gym,
      localOnlyDb: opened.localOnlyDb,
      photosDir: "no-photos",
      dataDir: "no-data",
      certFile: "no-cert",
      updateCopiesDir: "no-copies",
    }).listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
    const headersFor = (accountId: number) => {
      const { token, csrfToken } = startSession(gym, accountId, new Date());
      return { Cookie: `__Host-jeyos-session=${token}`, "X-CSRF-Token": csrfToken };
    };
    signedIn = { owner: headersFor(1), staff: headersFor(2) };
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    sqlite.close();
  });

  async function call(who: "owner" | "staff", method: string, path: string, body?: object) {
    const response = await fetch(`${baseUrl}/api/outage${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...signedIn[who] },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === "" ? null : (JSON.parse(text) as unknown) };
  }

  it("gives the closing list for today, and lets the owner change the closing time", async () => {
    expect(await call("staff", "GET", "/closing-list")).toEqual({
      status: 200,
      body: {
        day: manilaDate(new Date()),
        members: [{ id: memberId, name: "Ana Cruz", expiresOn: "2099-12-31", status: "active" }],
      },
    });
    expect(await call("staff", "GET", "/closing-time")).toEqual({
      status: 200,
      body: { closingTime: "21:00" },
    });
    expect(await call("owner", "PATCH", "/closing-time", { closingTime: "22:30" })).toEqual({
      status: 200,
      body: { closingTime: "22:30" },
    });
    expect((await call("staff", "GET", "/closing-time")).body).toEqual({ closingTime: "22:30" });
    expect((await call("owner", "PATCH", "/closing-time", { closingTime: "10 PM" })).status).toBe(
      400,
    );
  });

  it("takes each paper record with the paper's Manila time, marked as after the outage", async () => {
    const occurredAt = minutesAgo(60);

    expect(await call("staff", "POST", "/check-ins", { memberId, occurredAt })).toEqual({
      status: 201,
      body: null,
    });
    const renewal = { memberId, planId: 1, ...CASH, occurredAt };
    expect(await call("staff", "POST", "/renewals/preview", renewal)).toMatchObject({
      status: 200,
      body: { expiresBefore: "2099-12-31", paidSince: false },
    });
    expect((await call("staff", "POST", "/renewals", renewal)).status).toBe(201);
    expect((await call("staff", "POST", "/day-passes", { ...CASH, occurredAt })).status).toBe(201);
    const lines = [{ productId: 1, quantity: 2, addOnIds: [], memberId: null }];
    expect(await call("staff", "POST", "/sales", { ...CASH, lines, occurredAt })).toMatchObject({
      status: 201,
      body: { totalCentavos: 9000 },
    });

    const occurredUtc = new Date(`${occurredAt}:00+08:00`).toISOString();
    for (const table of ["check_ins", "renewals", "day_passes", "sales"]) {
      expect(
        sqlite.prepare(`SELECT occurred_at, entry_mode, entered_by_name FROM ${table}`).all(),
      ).toEqual([{ occurred_at: occurredUtc, entry_mode: "after_outage", entered_by_name: "Lee" }]);
    }
  });

  it("answers a refused paper record with its reason, and a missing time with the time box", async () => {
    const lines = [{ productId: 1, quantity: 1, addOnIds: [], memberId: null }];
    expect(
      await call("staff", "POST", "/sales", { ...CASH, lines, occurredAt: minutesAgo(30 * 60) }),
    ).toEqual({ status: 403, body: { error: "entry_needs_owner" } });
    expect(await call("staff", "POST", "/check-ins", { memberId })).toEqual({
      status: 400,
      body: {
        error: "invalid_request",
        details: { fields: { occurredAt: ["Enter the date and time on the paper log"] } },
      },
    });
    expect(
      await call("staff", "POST", "/check-ins", { memberId: 99, occurredAt: minutesAgo(5) }),
    ).toEqual({ status: 404, body: { error: "member_not_found" } });
  });
});
