// The payment routes through real HTTP, signed in as staff. Who may call them is the permission
// matrix's job (permission-matrix.test.ts); the rules for saving are in payments.service.test.ts
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { manilaDate } from "@jeyos/shared";
import type Database from "better-sqlite3";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { startSession } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { normalEntry } from "./entry-context.ts";
import { recordPayment } from "./payments.service.ts";

const STAFF = { accountId: 2, role: "staff", displayName: "Lee" } as const;

describe("payment routes", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let server: Server;
  let baseUrl: string;
  // Lee's browser at the desk: session cookie and CSRF token
  let staff: Record<string, string>;
  let photosDir: string;

  beforeEach(async () => {
    const opened = openTestDatabase();
    photosDir = mkdtempSync(join(tmpdir(), "jeyos-payment-routes-test-"));
    ({ sqlite, db: gym } = opened);
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    server = createApp({
      clientDir: "no-client",
      setupSecretFile: "no-secret",
      db: gym,
      localOnlyDb: opened.localOnlyDb,
      photosDir,
      dataDir: "no-data",
      certFile: "no-cert",
      updateCopiesDir: "no-copies",
    }).listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
    const { token, csrfToken } = startSession(gym, 2, new Date());
    staff = { Cookie: `__Host-jeyos-session=${token}`, "X-CSRF-Token": csrfToken };
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    sqlite.close();
    rmSync(photosDir, { recursive: true, force: true });
  });

  const list = (query: string) => fetch(`${baseUrl}/api/payments${query}`, { headers: staff });

  it("shows a day's cash and GCash payments with method, reference, and staff name", async () => {
    const now = new Date();
    gym.transaction(() => {
      recordPayment(gym, normalEntry(STAFF, now), {
        kind: "membership",
        amountCentavos: 80000,
        method: "cash",
        referenceNumber: null,
      });
      recordPayment(gym, normalEntry(STAFF, now), {
        kind: "day_pass",
        amountCentavos: 10000,
        method: "gcash",
        referenceNumber: "1023 456 789",
      });
    });

    const response = await list(`?date=${manilaDate(now)}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject([
      { method: "cash", amountCentavos: 80000, referenceNumber: null, enteredByName: "Lee" },
      {
        method: "gcash",
        amountCentavos: 10000,
        referenceNumber: "1023 456 789",
        enteredByName: "Lee",
      },
    ]);
    // Another day has none
    expect(await (await list("?date=2020-01-01")).json()).toEqual([]);
  });

  it.each([[""], ["?date=yesterday"], ["?date=2026-02-30"]])(
    "refuses %j as the day, naming the date",
    async (query) => {
      const response = await list(query);

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "invalid_request",
        details: { fields: { date: ["Enter a date like 2026-11-24"] } },
      });
    },
  );

  it("shows and saves how many days receipt photos are kept, refusing a number outside 1 to 365", async () => {
    // openTestDatabase already holds the owner, account 1
    const { token, csrfToken } = startSession(gym, 1, new Date());
    const headers = {
      Cookie: `__Host-jeyos-session=${token}`,
      "X-CSRF-Token": csrfToken,
      "Content-Type": "application/json",
    };
    const url = `${baseUrl}/api/payments/receipt-retention`;
    const save = (days: number) =>
      fetch(url, { method: "PATCH", headers, body: JSON.stringify({ days }) });
    const shown = async () => (await fetch(url, { headers })).json();

    expect(await shown()).toEqual({ days: 30 });
    expect((await save(60)).status).toBe(200);
    expect(await shown()).toEqual({ days: 60 });

    const refused = await save(0);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: "invalid_request",
      details: { fields: { days: ["Enter a whole number of days from 1 to 365"] } },
    });
    expect(await shown()).toEqual({ days: 60 });
  });

  describe("receipt photos", () => {
    const pay = (method: "cash" | "gcash") =>
      gym.transaction(() =>
        recordPayment(gym, normalEntry(STAFF, new Date()), {
          kind: "day_pass",
          amountCentavos: 10000,
          method,
          referenceNumber: method === "cash" ? null : "1023 456 789",
        }),
      );
    // The camera's picture as the request body, like a member photo
    const upload = (id: number | string, body: Buffer) =>
      fetch(`${baseUrl}/api/payments/${String(id)}/receipt`, {
        method: "POST",
        headers: { ...staff, "Content-Type": "image/jpeg" },
        body,
      });
    const screenshot = () =>
      sharp({ create: { width: 1080, height: 2400, channels: 3, background: "#ffffff" } })
        .png()
        .toBuffer();

    it("saves a GCash receipt and shows it back as a JPEG", async () => {
      const id = pay("gcash");

      expect((await upload(id, await screenshot())).status).toBe(204);

      const shown = await fetch(`${baseUrl}/api/payments/${String(id)}/receipt`, {
        headers: staff,
      });
      expect(shown.status).toBe(200);
      expect(shown.headers.get("content-type")).toBe("image/jpeg");
      const metadata = await sharp(Buffer.from(await shown.arrayBuffer())).metadata();
      expect(metadata).toMatchObject({ format: "jpeg", height: 1600 });
    });

    it("refuses a cash payment with 409 and something that isn't a picture with 415", async () => {
      const cash = await upload(pay("cash"), await screenshot());
      expect(cash.status).toBe(409);
      expect(await cash.json()).toEqual({ error: "not_e_wallet" });

      const notPicture = await upload(pay("gcash"), Buffer.from("MZ not really a photo"));
      expect(notPicture.status).toBe(415);
    });

    it("answers 404 for a missing payment and for a payment without a receipt", async () => {
      expect((await upload(999, await screenshot())).status).toBe(404);
      expect((await upload("abc", await screenshot())).status).toBe(404);
      const none = await fetch(`${baseUrl}/api/payments/${String(pay("gcash"))}/receipt`, {
        headers: staff,
      });
      expect(none.status).toBe(404);
      expect(await none.json()).toEqual({ error: "receipt_not_found" });
    });
  });
});
