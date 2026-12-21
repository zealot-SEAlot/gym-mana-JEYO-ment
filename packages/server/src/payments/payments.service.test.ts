import { paymentsOn } from "@jeyos/domain";
import { paymentSchema, pesosToCentavos } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { normalEntry } from "./entry-context.ts";
import type { EntryContext } from "./entry-context.ts";
import { recordPayment, voidPayment } from "./payments.service.ts";
import type { NewPayment } from "./payments.service.ts";

// 10:00 AM on November 24 in Manila
const NOW = new Date("2026-11-24T02:00:00.000Z");
// The owner account openTestDatabase adds, and the staff account each test adds
const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const STAFF = { accountId: 2, role: "staff", displayName: "Lee" } as const;

const CASH: NewPayment = {
  kind: "membership",
  amountCentavos: pesosToCentavos("800"),
  method: "cash",
  referenceNumber: null,
};
const GCASH: NewPayment = { ...CASH, method: "gcash", referenceNumber: "1023 456 789" };

describe("payments", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;

  beforeEach(() => {
    ({ sqlite, db: gym } = openTestDatabase());
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
  });

  afterEach(() => {
    sqlite.close();
  });

  // What an owning service does: its own transaction, with the payment inside it
  const record = (payment: NewPayment, context: EntryContext = normalEntry(STAFF, NOW)) =>
    gym.transaction(() => recordPayment(gym, context, payment));

  const count = (table: string) =>
    (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

  it("stores a ₱800 cash payment as 80000 centavos with the staff account", () => {
    const id = record(CASH);

    expect(
      sqlite
        .prepare(
          "SELECT kind, amount_centavos, method, reference_number, entry_mode, manila_date, entered_by_account_id, entered_by_name FROM payments WHERE id = ?",
        )
        .get(id),
    ).toEqual({
      kind: "membership",
      amount_centavos: 80000,
      method: "cash",
      reference_number: null,
      entry_mode: "normal",
      manila_date: "2026-11-24",
      entered_by_account_id: 2,
      entered_by_name: "Lee",
    });
    // A normal entry needs no audit row; only after-outage entries and voids get one (KTD9)
    expect(count("audit_log")).toBe(0);
  });

  it("refuses an e-wallet payment without a reference number", () => {
    expect(() => record({ ...GCASH, referenceNumber: null })).toThrow(
      "payments_reference_for_e_wallet",
    );
    expect(() => record({ ...GCASH, method: "maya", referenceNumber: "   " })).toThrow(
      "payments_reference_for_e_wallet",
    );
    expect(count("payments")).toBe(0);
  });

  it("refuses an e-wallet reference already on file, even differing only by case or spaces", () => {
    record({ ...GCASH, referenceNumber: "AB 12 cd" });

    for (const referenceNumber of ["AB 12 cd", "ab12CD", " a b 1 2 c d "]) {
      expect(() => record({ ...GCASH, referenceNumber })).toThrow(
        expect.objectContaining({ status: 409, code: "reference_on_file" }),
      );
    }
    // The same number under the other e-wallet is the same mistake
    expect(() => record({ ...GCASH, method: "maya", referenceNumber: "AB12CD" })).toThrow(
      "reference_on_file",
    );
    expect(count("payments")).toBe(1);
  });

  it("refuses 'ab12' after 'AB 12' when both come through the form's checked rule", () => {
    const fromForm = (referenceNumber: string) => ({
      ...GCASH,
      ...paymentSchema.parse({ method: "gcash", referenceNumber }),
    });
    record(fromForm("AB 12"));

    expect(() => record(fromForm("ab12"))).toThrow("reference_on_file");
  });

  it("takes a reference again once the mistyped payment is voided", () => {
    const mistyped = record(GCASH);
    gym.transaction(() => voidPayment(gym, mistyped, OWNER, "Wrong amount typed"));

    expect(record(GCASH)).toBeGreaterThan(mistyped);
  });

  it.each([[0], [-80000], [800.5]])("refuses an amount of %d centavos", (amountCentavos) => {
    expect(() => record({ ...CASH, amountCentavos })).toThrow(
      "A payment needs a positive whole number of centavos",
    );
    expect(count("payments")).toBe(0);
  });

  it("refuses a normal entry from more than a few minutes ago", () => {
    const anHourAgo = new Date(NOW.getTime() - 60 * 60 * 1000);

    expect(() => record(CASH, { ...normalEntry(STAFF, NOW), occurredAt: anHourAgo })).toThrow(
      "entry_needs_after_outage",
    );
    expect(count("payments")).toBe(0);
  });

  it("covers AE13: refuses a staff after-outage payment from 30 hours ago and takes the owner's", () => {
    const thirtyHoursAgo = new Date(NOW.getTime() - 30 * 60 * 60 * 1000);
    const paperEntry = (by: EntryContext["by"]): EntryContext => ({
      by,
      mode: "after_outage",
      occurredAt: thirtyHoursAgo,
      enteredAt: NOW,
    });

    expect(() => record(CASH, paperEntry(STAFF))).toThrow(
      expect.objectContaining({ status: 403, code: "entry_needs_owner" }),
    );
    expect(count("payments")).toBe(0);

    const id = record(CASH, paperEntry(OWNER));
    // Filed on the day it happened, 4:00 AM on November 23 in Manila, and marked after the outage
    expect(
      sqlite.prepare("SELECT manila_date, entry_mode, occurred_at FROM payments").get(),
    ).toEqual({
      manila_date: "2026-11-23",
      entry_mode: "after_outage",
      occurred_at: "2026-11-22T20:00:00.000Z",
    });
    expect(
      sqlite.prepare("SELECT table_name, row_id, action, account_name FROM audit_log").all(),
    ).toEqual([{ table_name: "payments", row_id: id, action: "back_entry", account_name: "Jeyo" }]);
  });

  it("disappears when the caller's transaction rolls back", () => {
    expect(() =>
      gym.transaction(() => {
        recordPayment(gym, normalEntry(STAFF, NOW), CASH);
        // Say the renewal this payment was for fails to save
        throw new Error("renewal refused");
      }),
    ).toThrow("renewal refused");

    expect(count("payments")).toBe(0);
  });

  it("rolls back what the caller saved before it when it is refused", () => {
    record(GCASH);

    expect(() =>
      gym.transaction(() => {
        // The first of two payments in one transaction, then one with a used reference
        recordPayment(gym, normalEntry(STAFF, NOW), CASH);
        recordPayment(gym, normalEntry(STAFF, NOW), GCASH);
      }),
    ).toThrow("reference_on_file");

    expect(count("payments")).toBe(1);
  });

  it("refuses to run outside a transaction", () => {
    expect(() => recordPayment(gym, normalEntry(STAFF, NOW), CASH)).toThrow(
      "recordPayment must run inside the transaction",
    );
    expect(() => voidPayment(gym, 1, OWNER, "Mistake")).toThrow(
      "voidPayment must run inside the transaction",
    );
  });

  describe("voidPayment", () => {
    it("voids a payment once, with an audit row naming who and why", () => {
      const id = record(GCASH);

      expect(gym.transaction(() => voidPayment(gym, id, OWNER, "Wrong amount typed"))).toBe(
        "voided",
      );
      expect(gym.transaction(() => voidPayment(gym, id, OWNER, "Again"))).toBe("already_voided");

      expect(sqlite.prepare("SELECT voided FROM payments").get()).toEqual({ voided: 1 });
      expect(
        sqlite
          .prepare(
            "SELECT table_name, row_id, action, account_name, record_manila_date, reason, before_json, after_json FROM audit_log",
          )
          .all(),
      ).toEqual([
        {
          table_name: "payments",
          row_id: id,
          action: "void",
          account_name: "Jeyo",
          record_manila_date: "2026-11-24",
          reason: "Wrong amount typed",
          before_json: JSON.stringify({ voided: false }),
          after_json: JSON.stringify({ voided: true }),
        },
      ]);
    });

    it("answers not found for a payment that doesn't exist", () => {
      expect(gym.transaction(() => voidPayment(gym, 999, OWNER, "Mistake"))).toBe(
        "payment_not_found",
      );
      expect(count("audit_log")).toBe(0);
    });
  });

  it("lists one Manila day's payments in order, voided ones included", () => {
    const yesterday = new Date(NOW.getTime() - 20 * 60 * 60 * 1000);
    record(CASH, { by: STAFF, mode: "after_outage", occurredAt: yesterday, enteredAt: NOW });
    const first = record(GCASH);
    const second = record({ ...CASH, kind: "sale", amountCentavos: 6500 });
    gym.transaction(() => voidPayment(gym, second, OWNER, "Customer changed their mind"));

    expect(paymentsOn(gym, "2026-11-24")).toEqual([
      {
        id: first,
        kind: "membership",
        amountCentavos: 80000,
        method: "gcash",
        referenceNumber: "1023 456 789",
        occurredAt: NOW.toISOString(),
        entryMode: "normal",
        voided: false,
        enteredByName: "Lee",
        hasReceipt: false,
      },
      {
        id: second,
        kind: "sale",
        amountCentavos: 6500,
        method: "cash",
        referenceNumber: null,
        occurredAt: NOW.toISOString(),
        entryMode: "normal",
        voided: true,
        enteredByName: "Lee",
        hasReceipt: false,
      },
    ]);
    expect(paymentsOn(gym, "2026-11-23")).toHaveLength(1);
  });
});
