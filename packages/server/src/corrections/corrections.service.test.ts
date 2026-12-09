// The owner's corrections and voids (U12) against a real gym database, built by the real
// services each track wrote, so every dependent number is checked after the change: stock,
// expiry, the door's answer, and the daily report (R41, R47, R61).
import { dailyReport } from "@jeyos/domain";
import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkInAtDesk, overrideRejection, scanAtDoor } from "../checkins/checkin.service.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { registerMember } from "../members/members.service.ts";
import { carryOverExpiry, expiryOf, renewMember } from "../membership/ledger.ts";
import { normalEntry } from "../payments/entry-context.ts";
import type { EntryContext } from "../payments/entry-context.ts";
import { correctPayment } from "../payments/payments.service.ts";
import { addPlan } from "../plans/plans.service.ts";
import { addProduct } from "../sales/products.service.ts";
import { recordSale } from "../sales/sales.service.ts";
import { recordRestock } from "../stock/restock.service.ts";
import { sellDayPass } from "../walkins/daypass.service.ts";
import { correctionRecords, VOIDS } from "./corrections.service.ts";
import type { VoidableRecords } from "./corrections.service.ts";

const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const LEE = { accountId: 2, role: "staff", displayName: "Lee" } as const;
// A moment in Manila, which is 8 hours ahead of UTC
const manila = (dayAndTime: string) => new Date(`${dayAndTime}+08:00`);
const DAY = "2026-09-15";
const CASH = { method: "cash", referenceNumber: null } as const;

describe("corrections", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let ana: number;
  // A ₱100 shelf item, 6 in stock
  let drink: number;

  beforeEach(() => {
    // Audit rows and void movements take their time from the clock. The owner corrects at 8 PM,
    // after the day's records and before the 9 PM closing time, unless a test says otherwise
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(manila(`${DAY}T20:00:00`));
    ({ sqlite, db: gym, localOnlyDb: localOnly } = openTestDatabase());
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    ana = registerMember(
      gym,
      localOnly,
      registerMemberSchema.parse({
        name: "Ana Cruz",
        phone: "09171234567",
        email: "",
        consentTextVersion: CONSENT_TEXT.version,
        storeOnGymPc: true,
        onlineBackup: true,
        reminders: false,
      }),
      OWNER,
      manila("2026-09-01T08:00:00"),
    ).id;
    addPlan(gym, { name: "Monthly", price: "800", length: 1, lengthUnit: "month" });
    ({ id: drink } = addProduct(gym, {
      name: "Energy drink",
      kind: "sealed",
      price: "100",
      lowStockLevel: 5,
      takesAddOns: false,
      needsMember: false,
    }));
    recordRestock(gym, normalEntry(OWNER, manila("2026-09-01T09:00:00")), {
      productId: drink,
      quantity: 6,
      amountPaid: null,
    });
  });

  afterEach(() => {
    sqlite.close();
    vi.useRealTimers();
  });

  const at = (time: string, day = DAY) => normalEntry(LEE, manila(`${day}T${time}`));
  const sell = (context: EntryContext) =>
    recordSale(gym, context, {
      ...CASH,
      lines: [{ productId: drink, quantity: 1, addOnIds: [], memberId: null }],
    });
  const renew = (context: EntryContext) =>
    renewMember(gym, context, { memberId: ana, planId: 1, ...CASH });
  const ownerVoids = (records: VoidableRecords, id: number, reason = "Mistake") =>
    VOIDS[records](gym, id, OWNER, reason, new Date());
  const stock = () =>
    (
      sqlite.prepare("SELECT stock_count AS n FROM products WHERE id = ?").get(drink) as {
        n: number;
      }
    ).n;
  const paymentOf = (table: string, id: number) =>
    (sqlite.prepare(`SELECT payment_id AS id FROM ${table} WHERE id = ?`).get(id) as { id: number })
      .id;
  const report = (day = DAY) => dailyReport(gym, day, "21:00");
  const rows = (query: string) => sqlite.prepare(query).all();

  it("AE11: voiding the September 25 renewal's payment makes October 28 late, moving the expiry to November 28", () => {
    carryOverExpiry(gym, ana, "2026-09-30", OWNER, manila("2026-09-01T09:30:00"));
    const { renewalId } = renew(at("10:00:00", "2026-09-25"));
    renew(at("10:00:00", "2026-10-28"));
    expect(expiryOf(gym, ana)).toBe("2026-11-30");

    expect(ownerVoids("payments", paymentOf("renewals", renewalId), "Paid twice")).toBe("voided");

    expect(expiryOf(gym, ana)).toBe("2026-11-28");
    // The renewal went with its payment (KTD19)
    expect(rows(`SELECT voided FROM renewals WHERE id = ${String(renewalId)}`)).toEqual([
      { voided: 1 },
    ]);
  });

  it("voids an energy-drink sale with its payment, returns one to stock, and lowers the day's total", () => {
    const { saleId } = sell(at("10:00:00"));
    sell(at("11:00:00"));
    expect(stock()).toBe(4);
    expect(report().takings.totalCentavos).toBe(20000);

    expect(ownerVoids("sales", saleId)).toBe("voided");

    expect(stock()).toBe(5);
    expect(
      rows(`SELECT voided FROM payments WHERE id = ${String(paymentOf("sales", saleId))}`),
    ).toEqual([{ voided: 1 }]);
    expect(report().takings.totalCentavos).toBe(10000);
    expect(report().income.salesCentavos).toBe(10000);
    expect(report().sales).toMatchObject([{ name: "Energy drink", quantity: 1 }]);
  });

  it.each([["sales"], ["payments"]] as const)(
    "ends with the same stock and report totals when the owner voids the sale through %s",
    (records) => {
      const { saleId } = sell(at("10:00:00"));

      expect(ownerVoids(records, records === "sales" ? saleId : paymentOf("sales", saleId))).toBe(
        "voided",
      );

      expect(stock()).toBe(6);
      expect(rows("SELECT voided FROM sales")).toEqual([{ voided: 1 }]);
      expect(rows("SELECT voided FROM payments WHERE kind = 'sale'")).toEqual([{ voided: 1 }]);
      expect(report().takings).toEqual({ cashCentavos: 0, eWalletCentavos: 0, totalCentavos: 0 });
      expect(report().sales).toEqual([]);
      // A second void through either route changes nothing
      expect(ownerVoids("sales", saleId)).toBe("already_voided");
      expect(ownerVoids("payments", paymentOf("sales", saleId))).toBe("already_voided");
      expect(stock()).toBe(6);
    },
  );

  describe("at the door", () => {
    let deviceId: number;
    let code: string;

    beforeEach(() => {
      deviceId = Number(
        sqlite
          .prepare(
            "INSERT INTO devices (token_hash, csrf_token, paired_at) VALUES (?, 'csrf', '2026-09-01T00:00:00.000Z')",
          )
          .run("a".repeat(64)).lastInsertRowid,
      );
      ({ code } = sqlite.prepare("SELECT code FROM members WHERE id = ?").get(ana) as {
        code: string;
      });
    });

    const scan = (scannedValue: string, time: string) =>
      scanAtDoor(
        gym,
        localOnly,
        "no-photos",
        { deviceId, scannedValue, address: "::1" },
        manila(`${DAY}T${time}`),
      );

    it("accepts the member's next scan after a voided scan-using check-in, and keeps that day's override listed (KTD8)", async () => {
      renew(at("06:00:00"));
      expect((await scan(code, "07:00:00")).result.accepted).toBe(true);
      expect((await scan(code, "09:00:00")).result.reason).toBe("already_used_today");
      const { id: rejectionId } = sqlite.prepare("SELECT max(id) AS id FROM rejections").get() as {
        id: number;
      };
      expect(overrideRejection(gym, rejectionId, LEE, manila(`${DAY}T09:01:00`))).toBe(
        "checked_in",
      );
      const { id: doorCheckIn } = sqlite
        .prepare("SELECT id FROM check_ins WHERE source = 'door'")
        .get() as { id: number };

      expect(ownerVoids("check-ins", doorCheckIn, "Scanned a friend's card")).toBe("voided");

      expect((await scan(code, "18:00:00")).result).toMatchObject({ accepted: true, reason: null });
      expect(report().deskCheckIns).toMatchObject([
        { kind: "override", enteredByName: "Lee", overriddenReason: "already_used_today" },
      ]);
    });

    it("refuses a day pass as not valid once its payment is voided (R47)", async () => {
      const pass = sellDayPass(gym, CASH, at("09:55:00"));
      const { token } = sqlite
        .prepare("SELECT token FROM day_passes WHERE id = ?")
        .get(pass.id) as {
        token: string;
      };

      expect(ownerVoids("payments", paymentOf("day_passes", pass.id), "Walked out")).toBe("voided");

      expect((await scan(token, "10:00:00")).result.reason).toBe("pass_not_valid");
      expect(rows("SELECT voided FROM day_passes")).toEqual([{ voided: 1 }]);
      expect(report().income.dayPassCentavos).toBe(0);
    });
  });

  describe("correcting a payment's method (U12 step 4)", () => {
    const cashSalePayment = () => paymentOf("sales", sell(at("10:00:00")).saleId);

    it("saves an unused e-wallet reference, with the method and reference before and after in its audit row", () => {
      const paymentId = cashSalePayment();

      expect(
        correctPayment(
          gym,
          paymentId,
          OWNER,
          { method: "gcash", referenceNumber: "1023 456 789" },
          "Paid by GCash",
        ),
      ).toBe("corrected");

      expect(report().takings).toEqual({
        cashCentavos: 0,
        eWalletCentavos: 10000,
        totalCentavos: 10000,
      });
      expect(
        rows(
          "SELECT table_name, action, reason, before_json, after_json FROM audit_log WHERE action = 'correct'",
        ),
      ).toEqual([
        {
          table_name: "payments",
          action: "correct",
          reason: "Paid by GCash",
          before_json: JSON.stringify({ method: "cash", referenceNumber: null }),
          after_json: JSON.stringify({ method: "gcash", referenceNumber: "1023 456 789" }),
        },
      ]);
    });

    it("refuses a reference already on file, ignoring spaces and case, and changes nothing", () => {
      renewMember(gym, at("09:00:00"), {
        memberId: ana,
        planId: 1,
        method: "maya",
        referenceNumber: "MY12",
      });
      const paymentId = cashSalePayment();

      expect(() =>
        correctPayment(gym, paymentId, OWNER, { method: "maya", referenceNumber: "my 12" }, "Maya"),
      ).toThrow("reference_on_file");
      expect(rows(`SELECT method FROM payments WHERE id = ${String(paymentId)}`)).toEqual([
        { method: "cash" },
      ]);
      expect(rows("SELECT count(*) AS n FROM audit_log WHERE action = 'correct'")).toEqual([
        { n: 0 },
      ]);
    });

    it("saves nothing for no change, and refuses a voided payment or one that doesn't exist", () => {
      const paymentId = cashSalePayment();

      expect(correctPayment(gym, paymentId, OWNER, CASH, "Checking")).toBe("unchanged");
      ownerVoids("payments", paymentId);
      expect(
        correctPayment(gym, paymentId, OWNER, { method: "gcash", referenceNumber: "1" }, "Late"),
      ).toBe("already_voided");
      expect(correctPayment(gym, 99, OWNER, CASH, "Nothing")).toBe("payment_not_found");
      expect(rows("SELECT count(*) AS n FROM audit_log WHERE action = 'correct'")).toEqual([
        { n: 0 },
      ]);
    });
  });

  it("voids a restock, lowering the count by its quantity", () => {
    const { movementId } = recordRestock(gym, normalEntry(OWNER, manila(`${DAY}T07:00:00`)), {
      productId: drink,
      quantity: 10,
      amountPaid: null,
    });
    expect(stock()).toBe(16);

    expect(ownerVoids("restocks", movementId, "Typed 10 for 1")).toBe("voided");

    expect(stock()).toBe(6);
  });

  it("voids a wrong carried-over date, so the right one can be entered (R44)", () => {
    carryOverExpiry(gym, ana, "2026-03-30", OWNER, manila(`${DAY}T07:00:00`));
    expect(carryOverExpiry(gym, ana, "2026-09-30", OWNER, manila(`${DAY}T07:10:00`))).toBe(
      "already_carried_over",
    );

    expect(ownerVoids("carried-over-expiries", 1, "Read the wrong line")).toBe("voided");

    expect(expiryOf(gym, ana)).toBeNull();
    expect(carryOverExpiry(gym, ana, "2026-09-30", OWNER, manila(`${DAY}T07:20:00`))).toBe("saved");
    expect(expiryOf(gym, ana)).toBe("2026-09-30");
    expect(ownerVoids("carried-over-expiries", 1)).toBe("already_voided");
  });

  it("answers not found for a record that doesn't exist, of every kind", () => {
    expect(
      (Object.keys(VOIDS) as VoidableRecords[]).map((records) => ownerVoids(records, 99)),
    ).toEqual([
      "check_in_not_found",
      "payment_not_found",
      "sale_not_found",
      "day_pass_not_found",
      "restock_not_found",
      "carried_over_expiry_not_found",
    ]);
  });

  it("writes each void's audit row with the values before and after and the record's own day (KTD9)", () => {
    const { saleId } = sell(at("10:00:00"));
    vi.setSystemTime(manila("2026-09-16T08:00:00"));

    ownerVoids("sales", saleId, "Customer returned it");

    expect(
      rows(
        "SELECT table_name, action, reason, record_manila_date, before_json, after_json, account_name FROM audit_log WHERE action = 'void' AND table_name <> 'stock_movements'",
      ),
    ).toEqual(
      ["payments", "sales"].map((table) => ({
        table_name: table,
        action: "void",
        reason: "Customer returned it",
        record_manila_date: DAY,
        before_json: JSON.stringify({ voided: false }),
        after_json: JSON.stringify({ voided: true }),
        account_name: "Jeyo",
      })),
    );
    // The void came the next morning, so the sale's day is marked changed after closing (R61)
    expect(report().changedAfterClosing).toBe(true);
  });

  it("lists a day's records by type, voided ones included, with member and staff names (U12 step 5)", () => {
    carryOverExpiry(gym, ana, "2026-09-30", OWNER, manila(`${DAY}T07:00:00`));
    const { renewalId } = renew(at("09:00:00"));
    checkInAtDesk(gym, ana, at("09:30:00"));
    const { saleId } = sell(at("10:00:00"));
    const pass = sellDayPass(gym, { method: "gcash", referenceNumber: "G1" }, at("11:00:00"));
    const { movementId } = recordRestock(gym, normalEntry(OWNER, manila(`${DAY}T12:00:00`)), {
      productId: drink,
      quantity: 3,
      amountPaid: "150",
    });
    ownerVoids("sales", saleId);
    // Another day's records stay out
    sell(at("10:00:00", "2026-09-16"));

    const day = correctionRecords(gym, localOnly, DAY);

    expect(day.carriedOverExpiries).toMatchObject([
      { expiresOn: "2026-09-30", name: "Ana Cruz", enteredByName: "Jeyo", voided: false },
    ]);
    expect(day.payments).toMatchObject([
      { id: paymentOf("renewals", renewalId), kind: "membership", name: "Ana Cruz" },
      { kind: "sale", voided: true, name: null, enteredByName: "Lee" },
      { kind: "day_pass", method: "gcash", referenceNumber: "G1" },
    ]);
    expect(day.checkIns).toMatchObject([
      { kind: "scan_using", source: "desk", name: "Ana Cruz", enteredByName: "Lee" },
    ]);
    expect(day.sales).toMatchObject([
      { id: saleId, items: "Energy drink × 1", totalCentavos: 10000, voided: true, name: null },
    ]);
    expect(day.dayPasses).toMatchObject([{ id: pass.id, amountCentavos: 8000, voided: false }]);
    expect(day.restocks).toMatchObject([
      { id: movementId, name: "Energy drink", quantity: 3, amountPaidCentavos: 15000 },
    ]);
  });
});
