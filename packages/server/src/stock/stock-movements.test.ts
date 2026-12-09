import { salesSection, stockOn } from "@jeyos/domain";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { addProduct } from "../sales/products.service.ts";
import { recordSale, voidSale } from "../sales/sales.service.ts";
import { correctStock, recordRestock, restockHistory, voidRestock } from "./restock.service.ts";
import { moveStock, voidMovement } from "./stock-movements.ts";

// 10:00 AM on November 23, 24, and 25 in Manila
const DAY_1 = new Date("2026-11-23T02:00:00.000Z");
const DAY_2 = new Date("2026-11-24T02:00:00.000Z");
const DAY_3 = new Date("2026-11-25T02:00:00.000Z");
// The owner account openTestDatabase adds, and the staff account each test adds
const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const STAFF = { accountId: 2, role: "staff", displayName: "Lee" } as const;

describe("stock", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let drink: number;

  beforeEach(() => {
    ({ sqlite, db: gym } = openTestDatabase());
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    ({ id: drink } = addProduct(gym, {
      name: "Energy drink",
      kind: "sealed",
      price: "45",
      lowStockLevel: 5,
      takesAddOns: false,
      needsMember: false,
    }));
  });

  afterEach(() => {
    sqlite.close();
  });

  const restock = (quantity: number, at: Date, amountPaid: string | null = null) =>
    recordRestock(gym, normalEntry(OWNER, at), { productId: drink, quantity, amountPaid });

  const sell = (quantity: number, at: Date) =>
    recordSale(gym, normalEntry(STAFF, at), {
      method: "cash",
      referenceNumber: null,
      lines: [{ productId: drink, quantity, addOnIds: [], memberId: null }],
    });

  const stockCount = () =>
    (
      sqlite.prepare("SELECT stock_count AS n FROM products WHERE id = ?").get(drink) as {
        n: number;
      }
    ).n;

  // The count must always be the sum of the movements (stock-movements.ts)
  const movementSum = () =>
    (
      sqlite
        .prepare(
          "SELECT coalesce(sum(quantity_change), 0) AS n FROM stock_movements WHERE product_id = ?",
        )
        .get(drink) as { n: number }
    ).n;

  it("keeps the count equal to the sum of its movements through restocks, sales, voids, and corrections", () => {
    const { movementId } = restock(10, DAY_1);
    const { saleId } = sell(3, DAY_1);
    expect(stockCount()).toBe(7);
    voidSale(gym, saleId, OWNER, "rang up twice", DAY_1);
    correctStock(gym, OWNER, DAY_2, { productId: drink, countedStock: 9, reason: "miscount" });
    voidRestock(gym, movementId, OWNER, "wrong item", DAY_2);

    expect(stockCount()).toBe(-1);
    expect(stockCount()).toBe(movementSum());
  });

  it("works out stock on an earlier day from the movements up to that day, not today's count", () => {
    restock(10, DAY_1);
    sell(2, DAY_2);
    sell(3, DAY_3);

    const on = (day: string) => stockOn(gym, day).find((item) => item.productId === drink);
    expect(on("2026-11-22")?.stockCount).toBe(0);
    expect(on("2026-11-23")?.stockCount).toBe(10);
    expect(on("2026-11-24")?.stockCount).toBe(8);
    expect(on("2026-11-25")?.stockCount).toBe(5);
    expect(stockCount()).toBe(5);
    // The daily report's low-stock list for each day comes from the same numbers (U11)
    expect(salesSection(gym, "2026-11-24").lowStock).toEqual([]);
    expect(salesSection(gym, "2026-11-25").lowStock).toEqual([
      {
        productId: drink,
        name: "Energy drink",
        lowStockLevel: 5,
        stockCount: 5,
        warning: "low_stock",
      },
    ]);
  });

  it("dates a sale's void on the sale's own day, so that day's stock is worked out again", () => {
    restock(10, DAY_1);
    const { saleId } = sell(4, DAY_1);
    voidSale(gym, saleId, OWNER, "customer returned it", DAY_2);

    expect(stockOn(gym, "2026-11-23")[0]?.stockCount).toBe(10);
  });

  it("lowers the count by a voided restock's quantity, once, with an audit row", () => {
    restock(4, DAY_1);
    const { movementId } = restock(10, DAY_1);

    expect(voidRestock(gym, movementId, OWNER, "entered twice", DAY_2)).toBe("voided");
    expect(voidRestock(gym, movementId, OWNER, "entered twice", DAY_2)).toBe("already_voided");
    expect(voidRestock(gym, 999, OWNER, "no such restock", DAY_2)).toBe("restock_not_found");

    expect(stockCount()).toBe(4);
    expect(
      sqlite
        .prepare("SELECT action, row_id, account_name, record_manila_date, reason FROM audit_log")
        .all(),
    ).toEqual([
      {
        action: "void",
        row_id: movementId,
        account_name: "Jeyo",
        record_manila_date: "2026-11-23",
        reason: "entered twice",
      },
    ]);
    // The purchase history still lists it, marked as voided
    expect(restockHistory(gym).map(({ quantity, voided }) => ({ quantity, voided }))).toEqual([
      { quantity: 10, voided: true },
      { quantity: 4, voided: false },
    ]);
  });

  it("accepts a restock without the amount paid, and shows the cost of one with it (R26)", () => {
    restock(10, DAY_1);
    restock(24, DAY_2, "890.50");

    expect(restockHistory(gym)).toMatchObject([
      { name: "Energy drink", quantity: 24, amountPaidCentavos: 89050, enteredByName: "Jeyo" },
      { name: "Energy drink", quantity: 10, amountPaidCentavos: null, manilaDate: "2026-11-23" },
    ]);
  });

  it("records a correction from 8 to 6 for breakage as -2 with the reason, the owner, and the time (R63)", () => {
    restock(8, DAY_1);

    expect(
      correctStock(gym, OWNER, DAY_2, { productId: drink, countedStock: 6, reason: "breakage" }),
    ).toEqual({ stockCount: 6 });

    expect(
      sqlite
        .prepare(
          "SELECT quantity_change, correction_reason, entered_by_name, entered_at FROM stock_movements WHERE kind = 'correction'",
        )
        .all(),
    ).toEqual([
      {
        quantity_change: -2,
        correction_reason: "breakage",
        entered_by_name: "Jeyo",
        entered_at: DAY_2.toISOString(),
      },
    ]);
    expect(stockCount()).toBe(6);
    expect(stockCount()).toBe(movementSum());
    expect(
      sqlite.prepare("SELECT action, reason, before_json, after_json FROM audit_log").get(),
    ).toEqual({
      action: "correct",
      reason: "breakage",
      before_json: '{"stockCount":8}',
      after_json: '{"stockCount":6}',
    });
  });

  it("saves nothing when the counted stock already matches", () => {
    restock(8, DAY_1);

    expect(
      correctStock(gym, OWNER, DAY_2, { productId: drink, countedStock: 8, reason: "miscount" }),
    ).toEqual({ stockCount: 8 });
    expect(sqlite.prepare("SELECT count(*) AS n FROM stock_movements").get()).toEqual({ n: 1 });
  });

  it("refuses to restock a menu item, or correct a product that doesn't exist", () => {
    const { id: shake } = addProduct(gym, {
      name: "Protein shake",
      kind: "menu",
      price: "120",
      lowStockLevel: null,
      takesAddOns: true,
      needsMember: false,
    });
    const entry = normalEntry(OWNER, DAY_1);

    expect(() =>
      recordRestock(gym, entry, { productId: shake, quantity: 5, amountPaid: null }),
    ).toThrow("not_a_shelf_item");
    expect(() =>
      correctStock(gym, OWNER, DAY_1, { productId: 999, countedStock: 1, reason: "other" }),
    ).toThrow("product_unavailable");
  });

  it("back-enters a paper restock at its original time, with a back_entry audit row (KTD19)", () => {
    restock(1, DAY_2);
    recordRestock(
      gym,
      { by: OWNER, mode: "after_outage", occurredAt: DAY_1, enteredAt: DAY_2 },
      { productId: drink, quantity: 6, amountPaid: null },
    );

    expect(stockOn(gym, "2026-11-23")[0]?.stockCount).toBe(6);
    expect(sqlite.prepare("SELECT action, table_name FROM audit_log").get()).toEqual({
      action: "back_entry",
      table_name: "stock_movements",
    });
  });

  it("refuses to run outside the caller's transaction, or to void a void", () => {
    expect(() =>
      moveStock(gym, normalEntry(OWNER, DAY_1), {
        kind: "restock",
        productId: drink,
        quantityChange: 1,
        amountPaidCentavos: null,
      }),
    ).toThrow("inside the transaction");
    expect(() => voidMovement(gym, 1, OWNER, DAY_1)).toThrow("inside the transaction");

    const { movementId } = restock(3, DAY_1);
    voidRestock(gym, movementId, OWNER, "mistake", DAY_1);
    const voidId = movementId + 1;
    expect(() => gym.transaction(() => voidMovement(gym, voidId, OWNER, DAY_1))).toThrow(
      "Only a restock or a sale movement",
    );
  });
});
