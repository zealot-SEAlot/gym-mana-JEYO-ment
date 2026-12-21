// The sale, product, and stock routes through real HTTP. Who may call each one is the permission
// matrix's job (permission-matrix.test.ts); the rules for saving are in sales.service.test.ts and
// stock-movements.test.ts. The two staff refusals U10 names are checked here too.
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { startSession } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";

const DRINK = {
  name: "Energy drink",
  kind: "sealed",
  price: "45",
  lowStockLevel: 5,
  takesAddOns: false,
  needsMember: false,
};

describe("sale and stock routes", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let server: Server;
  let baseUrl: string;
  // Jeyo's and Lee's browsers: session cookie and CSRF token
  let owner: Record<string, string>;
  let staff: Record<string, string>;

  beforeEach(async () => {
    const opened = openTestDatabase();
    ({ sqlite, db: gym } = opened);
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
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
    const browser = (accountId: number) => {
      const { token, csrfToken } = startSession(gym, accountId, new Date());
      return { Cookie: `__Host-jeyos-session=${token}`, "X-CSRF-Token": csrfToken };
    };
    owner = browser(1);
    staff = browser(2);
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    sqlite.close();
  });

  const call = async (
    as: Record<string, string>,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: unknown }> => {
    const response = await fetch(`${baseUrl}/api/sales${path}`, {
      method,
      headers: { ...as, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === "" ? undefined : JSON.parse(text) };
  };

  it("lets staff ring up a sale and see the new count and warning (F4, AE6)", async () => {
    const { body: added } = await call(owner, "POST", "/products", DRINK);
    const { id } = added as { id: number };
    await call(owner, "POST", "/restocks", { productId: id, quantity: 6, amountPaid: "" });

    const { body: shown } = await call(staff, "GET", "/catalog");
    expect(shown).toMatchObject({ products: [{ id, name: "Energy drink", stockCount: 6 }] });

    const sold = await call(staff, "POST", "", {
      method: "gcash",
      referenceNumber: "1023 456",
      lines: [{ productId: id, quantity: 1, addOnIds: [], memberId: null }],
    });
    expect(sold).toEqual({
      status: 201,
      body: {
        saleId: 1,
        paymentId: 1,
        totalCentavos: 4500,
        stock: [{ productId: id, name: "Energy drink", stockCount: 5, warning: "low_stock" }],
      },
    });
    expect(sqlite.prepare("SELECT entered_by_name FROM sales").get()).toEqual({
      entered_by_name: "Lee",
    });
  });

  it("refuses a staff restock and a staff stock correction", async () => {
    await call(owner, "POST", "/products", DRINK);

    expect(
      await call(staff, "POST", "/restocks", { productId: 1, quantity: 6, amountPaid: null }),
    ).toEqual({ status: 403, body: { error: "not_allowed" } });
    expect(
      await call(staff, "POST", "/stock-corrections", {
        productId: 1,
        countedStock: 0,
        reason: "breakage",
      }),
    ).toEqual({ status: 403, body: { error: "not_allowed" } });
    expect(sqlite.prepare("SELECT count(*) AS n FROM stock_movements").get()).toEqual({ n: 0 });
  });

  it("lets the owner keep the product list, refusing a name already in use", async () => {
    expect(await call(owner, "POST", "/products", DRINK)).toEqual({ status: 201, body: { id: 1 } });
    expect(
      await call(owner, "POST", "/products", { ...DRINK, name: "ENERGY DRINK" }),
    ).toMatchObject({ status: 409, body: { error: "name_taken" } });

    const change = { name: "Energy drink", price: "50", lowStockLevel: 3, retired: false };
    expect(await call(owner, "PATCH", "/products/1", change)).toEqual({
      status: 204,
      body: undefined,
    });
    expect(
      await call(owner, "PATCH", "/products/1", { ...change, lowStockLevel: null }),
    ).toMatchObject({
      status: 400,
      body: { details: { fields: { lowStockLevel: [expect.any(String)] } } },
    });
    expect(await call(owner, "PATCH", "/products/9", change)).toMatchObject({
      status: 404,
      body: { error: "product_not_found" },
    });
    expect(await call(owner, "PATCH", "/products/x", change)).toMatchObject({ status: 404 });

    expect(await call(owner, "POST", "/add-ons", { name: "Banana", price: "15" })).toEqual({
      status: 201,
      body: { id: 1 },
    });
    const banana = { name: "Banana", price: "20", retired: false };
    expect((await call(owner, "PATCH", "/add-ons/1", banana)).status).toBe(204);
    expect(await call(owner, "PATCH", "/add-ons/9", banana)).toMatchObject({
      status: 404,
      body: { error: "add_on_not_found" },
    });

    expect(sqlite.prepare("SELECT price_centavos, low_stock_level FROM products").get()).toEqual({
      price_centavos: 5000,
      low_stock_level: 3,
    });
  });

  it("lists restocks for the owner and corrects a count", async () => {
    await call(owner, "POST", "/products", DRINK);
    expect(
      await call(owner, "POST", "/restocks", { productId: 1, quantity: 8, amountPaid: "300" }),
    ).toEqual({ status: 201, body: { movementId: 1, stockCount: 8 } });

    expect(
      await call(owner, "POST", "/stock-corrections", {
        productId: 1,
        countedStock: 6,
        reason: "breakage",
      }),
    ).toEqual({ status: 200, body: { stockCount: 6 } });
    expect((await call(owner, "GET", "/restocks")).body).toMatchObject([
      { name: "Energy drink", quantity: 8, amountPaidCentavos: 30000, voided: false },
    ]);
  });
});
