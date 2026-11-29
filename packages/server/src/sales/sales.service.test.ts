import { coachingSessionsOf, salesSection } from "@jeyos/domain";
import { CONSENT_TEXT } from "@jeyos/shared";
import type { Sale } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { registerMember } from "../members/members.service.ts";
import { normalEntry } from "../payments/entry-context.ts";
import type { EntryContext } from "../payments/entry-context.ts";
import { recordRestock } from "../stock/restock.service.ts";
import { addAddOn, addProduct, updateAddOn, updateProduct } from "./products.service.ts";
import { recordSale, voidSale } from "./sales.service.ts";

// 10:00 AM on November 24 in Manila, and 30 hours later
const NOW = new Date("2026-11-24T02:00:00.000Z");
const LATER = new Date("2026-11-25T08:00:00.000Z");
// The owner account openTestDatabase adds, and the staff account each test adds
const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const STAFF = { accountId: 2, role: "staff", displayName: "Lee" } as const;

describe("sales", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let drink: number;
  let shake: number;
  let coaching: number;
  let banana: number;
  let egg: number;

  beforeEach(() => {
    ({ sqlite, db: gym, localOnlyDb: localOnly } = openTestDatabase());
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    const menu = { kind: "menu", lowStockLevel: null, needsMember: false } as const;
    ({ id: drink } = addProduct(gym, {
      name: "Energy drink",
      kind: "sealed",
      price: "45",
      lowStockLevel: 5,
      takesAddOns: false,
      needsMember: false,
    }));
    ({ id: shake } = addProduct(gym, {
      ...menu,
      name: "Protein shake",
      price: "120",
      takesAddOns: true,
    }));
    ({ id: coaching } = addProduct(gym, {
      ...menu,
      name: "Coaching session",
      price: "300",
      takesAddOns: false,
      needsMember: true,
    }));
    ({ id: banana } = addAddOn(gym, { name: "Banana", price: "15" }));
    ({ id: egg } = addAddOn(gym, { name: "Egg", price: "12.50" }));
  });

  afterEach(() => {
    sqlite.close();
  });

  const line = (productId: number, quantity = 1, addOnIds: number[] = []) => ({
    productId,
    quantity,
    addOnIds,
    memberId: null,
  });
  const cash = (...lines: Sale["lines"]): Sale => ({
    method: "cash",
    referenceNumber: null,
    lines,
  });
  const sell = (sale: Sale, context: EntryContext = normalEntry(STAFF, NOW)) =>
    recordSale(gym, context, sale);
  const restock = (quantity: number) =>
    recordRestock(gym, normalEntry(OWNER, NOW), { productId: drink, quantity, amountPaid: null });

  const count = (table: string) =>
    (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

  it("leaves 5 and warns of low stock after selling one of 6 with a low-stock level of 5 (AE6)", () => {
    restock(6);

    expect(sell(cash(line(drink))).stock).toEqual([
      { productId: drink, name: "Energy drink", stockCount: 5, warning: "low_stock" },
    ]);
  });

  it("records a shake with banana and egg and an energy drink, taking stock only for the drink (F4, R25)", () => {
    restock(10);

    const { saleId, totalCentavos, stock } = sell(cash(line(shake, 1, [banana, egg]), line(drink)));

    // ₱120 + ₱15 + ₱12.50 for the shake, ₱45 for the drink
    expect(totalCentavos).toBe(19250);
    expect(stock).toEqual([
      { productId: drink, name: "Energy drink", stockCount: 9, warning: null },
    ]);
    expect(
      sqlite
        .prepare(
          "SELECT a.add_on_id, a.price_centavos FROM sale_line_add_ons a JOIN sale_lines l ON l.id = a.sale_line_id WHERE l.sale_id = ? ORDER BY a.add_on_id",
        )
        .all(saleId),
    ).toEqual([
      { add_on_id: banana, price_centavos: 1500 },
      { add_on_id: egg, price_centavos: 1250 },
    ]);
    expect(sqlite.prepare("SELECT kind, amount_centavos, method FROM payments").get()).toEqual({
      kind: "sale",
      amount_centavos: 19250,
      method: "cash",
    });
    // The restock and the drink: nothing for the shake or its add-ons
    expect(
      sqlite.prepare("SELECT product_id, quantity_change FROM stock_movements ORDER BY id").all(),
    ).toEqual([
      { product_id: drink, quantity_change: 10 },
      { product_id: drink, quantity_change: -1 },
    ]);
  });

  it("sells an item already at zero, shows -1 out of stock, and a restock of 10 then shows 9 (R23)", () => {
    expect(sell(cash(line(drink))).stock[0]).toMatchObject({
      stockCount: -1,
      warning: "out_of_stock",
    });

    expect(restock(10).stockCount).toBe(9);
  });

  it("returns stock only once when the same sale is voided twice, with its payment", () => {
    restock(10);
    const { saleId } = sell(cash(line(drink, 3)));

    expect(voidSale(gym, saleId, OWNER, "rang up twice", NOW)).toBe("voided");
    expect(voidSale(gym, saleId, OWNER, "rang up twice", NOW)).toBe("already_voided");
    expect(voidSale(gym, 999, OWNER, "no such sale", NOW)).toBe("sale_not_found");

    expect(sqlite.prepare("SELECT stock_count FROM products WHERE id = ?").get(drink)).toEqual({
      stock_count: 10,
    });
    expect(sqlite.prepare("SELECT voided FROM payments").get()).toEqual({ voided: 1 });
    // One void row for the payment and one for the sale (KTD9)
    expect(sqlite.prepare("SELECT table_name, reason FROM audit_log ORDER BY id").all()).toEqual([
      { table_name: "payments", reason: "rang up twice" },
      { table_name: "sales", reason: "rang up twice" },
    ]);
    // A voided sale leaves the day's sales section
    expect(salesSection(gym, "2026-11-24")).toMatchObject({ products: [], totalCentavos: 0 });
  });

  it("refuses a coaching sale without a member, and lists one with a member on its date", () => {
    expect(() => sell(cash(line(coaching)))).toThrow("member_required");
    expect(count("sales")).toBe(0);
    expect(count("payments")).toBe(0);

    const { id: memberId } = registerMember(
      gym,
      localOnly,
      {
        name: "Ana Cruz",
        phone: "09171234567",
        email: null,
        consentTextVersion: CONSENT_TEXT.version,
        storeOnGymPc: true,
        onlineBackup: true,
        reminders: false,
      },
      STAFF,
      NOW,
    );
    expect(() => sell(cash({ ...line(coaching), memberId: 999 }))).toThrow("member_not_found");
    sell(cash({ ...line(coaching), memberId }));

    expect(coachingSessionsOf(gym, memberId)).toEqual([
      { manilaDate: "2026-11-24", name: "Coaching session", quantity: 1 },
    ]);
  });

  it("keeps earlier sale totals after a price change (R24)", () => {
    sell(cash(line(shake, 2, [banana])));
    updateProduct(gym, shake, {
      name: "Protein shake",
      price: "150",
      lowStockLevel: null,
      retired: false,
    });
    updateAddOn(gym, banana, { name: "Banana", price: "20", retired: false });

    expect(salesSection(gym, "2026-11-24")).toEqual({
      products: [
        {
          productId: shake,
          name: "Protein shake",
          kind: "menu",
          quantity: 2,
          totalCentavos: 27000,
        },
      ],
      totalCentavos: 27000,
      // The drink was never restocked
      lowStock: [expect.objectContaining({ productId: drink, warning: "out_of_stock" })],
    });
    // The next sale takes the new prices
    expect(sell(cash(line(shake, 1, [banana]))).totalCentavos).toBe(17000);
  });

  it("refuses a sale where every item is free, saving no payment (U6)", () => {
    // The owner's form refuses ₱0 (priceSchema), but the database allows it, so the sale checks too
    const { id: water } = addProduct(gym, {
      name: "Free water",
      kind: "menu",
      price: "0",
      lowStockLevel: null,
      takesAddOns: false,
      needsMember: false,
    });

    expect(() => sell(cash(line(water)))).toThrow("sale_total_zero");
    expect(count("payments")).toBe(0);
    // A free item on a paid sale is fine
    expect(sell(cash(line(water), line(shake))).totalCentavos).toBe(12000);
  });

  it("refuses retired items, add-ons on an item that takes none, and unknown add-ons", () => {
    updateProduct(gym, drink, {
      name: "Energy drink",
      price: "45",
      lowStockLevel: 5,
      retired: true,
    });
    updateAddOn(gym, egg, { name: "Egg", price: "12.50", retired: true });

    expect(() => sell(cash(line(drink)))).toThrow("product_unavailable");
    expect(() => sell(cash(line(coaching, 1, [banana])))).toThrow("add_ons_not_allowed");
    expect(() => sell(cash(line(shake, 1, [egg])))).toThrow("add_on_unavailable");
    expect(count("sales")).toBe(0);
  });

  it("rolls the whole sale back when its payment is refused", () => {
    restock(5);
    const gcash = { ...cash(line(drink)), method: "gcash", referenceNumber: "AB 12" } as const;
    sell(gcash);

    expect(() => sell({ ...gcash, referenceNumber: "ab12" })).toThrow("reference_on_file");
    expect(count("sales")).toBe(1);
    expect(sqlite.prepare("SELECT stock_count FROM products WHERE id = ?").get(drink)).toEqual({
      stock_count: 4,
    });
  });

  it("back-enters a paper sale at its original time, and refuses staff past 24 hours (KTD19, AE13)", () => {
    restock(5);
    const paper = (by: EntryContext["by"]): EntryContext => ({
      by,
      mode: "after_outage",
      occurredAt: NOW,
      enteredAt: LATER,
    });

    expect(() => sell(cash(line(drink)), paper(STAFF))).toThrow("entry_needs_owner");
    sell(cash(line(drink)), paper(OWNER));

    expect(sqlite.prepare("SELECT manila_date, entry_mode FROM sales").get()).toEqual({
      manila_date: "2026-11-24",
      entry_mode: "after_outage",
    });
    expect(
      sqlite
        .prepare("SELECT table_name FROM audit_log WHERE action = 'back_entry' ORDER BY id")
        .all(),
      // The sale's row covers its lines and stock movements, which take its time and mode
    ).toEqual([{ table_name: "payments" }, { table_name: "sales" }]);
    expect(
      sqlite
        .prepare("SELECT manila_date, entry_mode FROM stock_movements WHERE kind = 'sale'")
        .get(),
    ).toEqual({
      manila_date: "2026-11-24",
      entry_mode: "after_outage",
    });
  });
});
