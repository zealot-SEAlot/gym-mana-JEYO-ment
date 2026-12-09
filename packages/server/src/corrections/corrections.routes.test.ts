// The corrections routes through real HTTP (U12). The numbers each void changes are checked in
// corrections.service.test.ts; this checks the answers, the reason and payment rules, staff
// being refused, and the daily report's mark after a late void (R61).
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { manilaDate } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { startSession } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { addProduct } from "../sales/products.service.ts";
import { recordSale } from "../sales/sales.service.ts";

const LEE = { accountId: 2, role: "staff", displayName: "Lee" } as const;
const CASH_FORM = { method: "cash", referenceNumber: null } as const;

describe("corrections routes", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let server: Server;
  let baseUrl: string;
  let owner: Record<string, string>;
  let staff: Record<string, string>;
  // A ₱100 cash sale rung up by Lee yesterday, and its payment
  let yesterday: string;
  let saleId: number;
  let paymentId: number;

  beforeEach(async () => {
    const opened = openTestDatabase();
    ({ sqlite, db: gym } = opened);
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    const { id: menuItem } = addProduct(gym, {
      name: "Shake",
      kind: "menu",
      price: "100",
      lowStockLevel: null,
      takesAddOns: false,
      needsMember: false,
    });
    const soldAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
    yesterday = manilaDate(soldAt);
    ({ saleId } = recordSale(gym, normalEntry(LEE, soldAt), {
      method: "cash",
      referenceNumber: null,
      lines: [{ productId: menuItem, quantity: 1, addOnIds: [], memberId: null }],
    }));
    ({ id: paymentId } = sqlite.prepare("SELECT payment_id AS id FROM sales").get() as {
      id: number;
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
    const session = (accountId: number) => {
      const { token, csrfToken } = startSession(gym, accountId, new Date());
      return {
        Cookie: `__Host-jeyos-session=${token}`,
        "X-CSRF-Token": csrfToken,
        "Content-Type": "application/json",
      };
    };
    owner = session(1);
    staff = session(2);
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    sqlite.close();
  });

  const call = (method: string, path: string, headers: Record<string, string>, body?: object) =>
    fetch(`${baseUrl}/api/corrections${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const report = async () =>
    (await (
      await fetch(`${baseUrl}/api/reports/daily?date=${yesterday}`, { headers: owner })
    ).json()) as { changedAfterClosing: boolean; takings: { totalCentavos: number } };

  it("lists a day's records for the owner", async () => {
    const response = await call("GET", `?date=${yesterday}`, owner);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      manilaDate: yesterday,
      sales: [{ id: saleId, items: "Shake × 1", enteredByName: "Lee" }],
      payments: [{ id: paymentId, kind: "sale", method: "cash" }],
    });
    expect((await call("GET", "?date=yesterday", owner)).status).toBe(400);
  });

  it("voids a sale the next day, and the report for its day shows the mark (R61)", async () => {
    expect(await report()).toMatchObject({
      changedAfterClosing: false,
      takings: { totalCentavos: 10000 },
    });

    const response = await call("POST", `/sales/${String(saleId)}/void`, owner, {
      reason: "Rang up twice",
    });

    expect(response.status).toBe(204);
    expect(await report()).toMatchObject({
      changedAfterClosing: true,
      takings: { totalCentavos: 0 },
    });
    // Voiding it again, or through its payment, says it is already voided
    expect(
      await (
        await call("POST", `/payments/${String(paymentId)}/void`, owner, { reason: "x" })
      ).json(),
    ).toEqual({ error: "already_voided" });
  });

  it("needs a reason, and answers not found for a record that doesn't exist", async () => {
    const noReason = await call("POST", `/sales/${String(saleId)}/void`, owner, { reason: " " });
    expect(noReason.status).toBe(400);
    expect(await noReason.json()).toEqual({
      error: "invalid_request",
      details: { fields: { reason: ["Say why, like: rang up twice"] } },
    });

    const missing = await call("POST", "/check-ins/99/void", owner, { reason: "Mistake" });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "check_in_not_found" });
    expect((await call("POST", "/day-passes/abc/void", owner, { reason: "Mistake" })).status).toBe(
      404,
    );
  });

  it("refuses a cash payment corrected to e-wallet without a reference, and saves one with an unused reference", async () => {
    const path = `/payments/${String(paymentId)}`;
    const reason = "Paid by GCash";

    const refused = await call("PATCH", path, owner, {
      method: "gcash",
      referenceNumber: "",
      reason,
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: "invalid_request",
      details: {
        fields: { referenceNumber: ["Type the reference number from the GCash or Maya receipt"] },
      },
    });

    const saved = await call("PATCH", path, owner, {
      method: "gcash",
      referenceNumber: "1023 456 789",
      reason,
    });
    expect(saved.status).toBe(204);
    expect(sqlite.prepare("SELECT method, reference_number FROM payments").all()).toEqual([
      { method: "gcash", reference_number: "1023 456 789" },
    ]);
    expect((await call("PATCH", "/payments/99", owner, { ...CASH_FORM, reason })).status).toBe(404);
  });

  it("refuses a staff attempt to void or correct anything", async () => {
    for (const [method, path] of [
      ["POST", `/sales/${String(saleId)}/void`],
      ["POST", `/payments/${String(paymentId)}/void`],
      ["PATCH", `/payments/${String(paymentId)}`],
      ["GET", `?date=${yesterday}`],
    ] as const) {
      const response = await call(
        method,
        path,
        staff,
        method === "GET" ? undefined : { ...CASH_FORM, reason: "Mistake" },
      );
      expect(response.status).toBe(403);
    }
    expect(sqlite.prepare("SELECT voided FROM sales").all()).toEqual([{ voided: 0 }]);
  });
});
