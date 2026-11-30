// The daily report (U11) against a real gym database, built by the real services each track
// wrote. Here rather than next to daily-report.ts, because the domain package has no database
// to test with (as membership-section.test.ts).
import { dailyReport } from "@jeyos/domain";
import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeAudit } from "../audit/audit-log.ts";
import { checkInAtDesk, overrideRejection } from "../checkins/checkin.service.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { registerMember } from "../members/members.service.ts";
import { carryOverExpiry, renewMember, voidRenewal } from "../membership/ledger.ts";
import { normalEntry } from "../payments/entry-context.ts";
import type { EntryContext } from "../payments/entry-context.ts";
import { addPlan } from "../plans/plans.service.ts";
import { addProduct } from "../sales/products.service.ts";
import { recordSale, voidSale } from "../sales/sales.service.ts";
import { writeSetting } from "../settings/settings.ts";
import { recordRestock } from "../stock/restock.service.ts";
import { sellDayPass, voidDayPass } from "../walkins/daypass.service.ts";
import { closingTime } from "./reports.service.ts";

const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const LEE = { accountId: 2, role: "staff", displayName: "Lee" } as const;
// A moment in Manila, which is 8 hours ahead of UTC
const manila = (dayAndTime: string) => new Date(`${dayAndTime}+08:00`);
const DAY = "2026-09-15";
const CASH = { method: "cash", referenceNumber: null } as const;

describe("dailyReport", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let ana: number;
  // A ₱100 shelf item with a low-stock warning at 5
  let drink: number;

  beforeEach(() => {
    // Audit rows take their time from the clock, so each test sets it to when the owner acts
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(manila(`${DAY}T08:00:00`));
    const opened = openTestDatabase();
    ({ sqlite, db: gym } = opened);
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    ana = registerMember(
      gym,
      opened.localOnlyDb,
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

  const at = (time: string) => normalEntry(LEE, manila(`${DAY}T${time}`));
  const sell = (context: EntryContext, quantity = 1) =>
    recordSale(gym, context, {
      ...CASH,
      lines: [{ productId: drink, quantity, addOnIds: [], memberId: null }],
    });
  const renew = (context: EntryContext, payment: object = CASH) =>
    renewMember(gym, context, { memberId: ana, planId: 1, ...CASH, ...payment });
  const report = (day = DAY) => dailyReport(gym, day, "21:00");

  it("splits the takings into cash and e-wallet, and the income by what it was for (R28)", () => {
    sell(at("10:00:00"));
    renew(at("11:00:00"), { method: "gcash", referenceNumber: "1023 456 789" });
    sellDayPass(gym, CASH, at("12:00:00"));

    const day = report();

    expect(day.takings).toEqual({
      cashCentavos: 18000,
      eWalletCentavos: 80000,
      totalCentavos: 98000,
    });
    expect(day.income).toEqual({
      membershipCentavos: 80000,
      dayPassCentavos: 8000,
      salesCentavos: 10000,
    });
    expect(day.sales).toEqual([
      { productId: drink, name: "Energy drink", kind: "sealed", quantity: 1, totalCentavos: 10000 },
    ]);
    // Each e-wallet payment with its reference and who took it, to match the GCash history
    expect(day.eWalletPayments).toMatchObject([
      {
        kind: "membership",
        method: "gcash",
        referenceNumber: "1023 456 789",
        amountCentavos: 80000,
        enteredByName: "Lee",
      },
    ]);
    expect(day.walkIns).toMatchObject([{ amountCentavos: 8000, enteredByName: "Lee" }]);
    expect(day.renewals).toMatchObject([{ memberId: ana, amountCentavos: 80000 }]);
  });

  it("counts a carried-over expiry as no income (R44)", () => {
    carryOverExpiry(gym, ana, "2026-10-01", OWNER, manila(`${DAY}T10:00:00`));

    expect(report().takings.totalCentavos).toBe(0);
    expect(report().income.membershipCentavos).toBe(0);
    expect(report().renewals).toEqual([]);
  });

  it("leaves a voided payment out of every total", () => {
    const { saleId } = sell(at("10:00:00"));
    const { renewalId } = renew(at("10:30:00"), {
      method: "maya",
      referenceNumber: "M 555",
    });
    const pass = sellDayPass(gym, CASH, at("11:00:00"));
    sell(at("11:30:00"), 2);
    vi.setSystemTime(manila(`${DAY}T12:00:00`));
    voidSale(gym, saleId, OWNER, "Rang up twice", manila(`${DAY}T12:00:00`));
    voidRenewal(gym, renewalId, OWNER, "Wrong member");
    voidDayPass(gym, pass.id, OWNER, "Walked out");

    const day = report();

    expect(day.takings).toEqual({ cashCentavos: 20000, eWalletCentavos: 0, totalCentavos: 20000 });
    expect(day.income).toEqual({ membershipCentavos: 0, dayPassCentavos: 0, salesCentavos: 20000 });
    expect(day.eWalletPayments).toEqual([]);
    expect(day.walkIns).toEqual([]);
    expect(day.sales).toMatchObject([{ quantity: 2, totalCentavos: 20000 }]);
  });

  it("lists a desk override with its staff account and the rejection it overrode (R28, R58)", () => {
    renew(at("06:00:00"));
    checkInAtDesk(gym, ana, at("06:05:00"));
    // The door refused her second scan that evening (U5 stores it this way)
    sqlite.exec("INSERT INTO door_events (id) VALUES (1)");
    sqlite.exec(
      `INSERT INTO rejections (door_event_id, occurred_at, manila_date, reason, member_id) VALUES (1, '${manila(`${DAY}T18:00:00`).toISOString()}', '${DAY}', 'already_used_today', ${String(ana)})`,
    );
    expect(overrideRejection(gym, 1, LEE, manila(`${DAY}T18:01:00`))).toBe("checked_in");

    const day = report();

    expect(day.deskCheckIns).toMatchObject([
      { memberId: ana, kind: "scan_using", enteredByName: "Lee", overriddenReason: null },
      {
        memberId: ana,
        kind: "override",
        enteredByName: "Lee",
        overriddenReason: "already_used_today",
      },
    ]);
    expect(day.checkInCounts).toEqual({
      total: 2,
      members: 2,
      walkIns: 0,
      atDoor: 0,
      atDesk: 1,
      overrides: 1,
    });
  });

  it("lists each record entered after an outage, and each refused one (R28, R46)", () => {
    renew(at("06:00:00"));
    // The power was out from 2 PM; Lee types in the paper log at 5 PM, before closing
    vi.setSystemTime(manila(`${DAY}T17:00:00`));
    const typedAt = manila(`${DAY}T17:00:00`);
    const paper = (time: string): EntryContext => ({
      by: LEE,
      mode: "after_outage",
      occurredAt: manila(`${DAY}T${time}`),
      enteredAt: typedAt,
    });
    checkInAtDesk(gym, ana, paper("14:10:00"));
    const { saleId } = sell(paper("14:20:00"));
    gym.transaction(() => {
      writeAudit(gym, {
        tableName: "sales",
        rowId: null,
        action: "back_entry_refused",
        account: { id: LEE.accountId, displayName: LEE.displayName },
        recordManilaDate: DAY,
        reason: "entry_needs_owner",
      });
    });

    const day = report();

    expect(day.afterOutage).toEqual([
      {
        record: "check_in",
        id: 1,
        occurredAt: manila(`${DAY}T14:10:00`).toISOString(),
        enteredAt: typedAt.toISOString(),
        enteredByName: "Lee",
      },
      {
        record: "sale",
        id: saleId,
        occurredAt: manila(`${DAY}T14:20:00`).toISOString(),
        enteredAt: typedAt.toISOString(),
        enteredByName: "Lee",
      },
    ]);
    expect(day.deskCheckIns).toMatchObject([{ entryMode: "after_outage" }]);
    expect(day.refusedBackEntries).toMatchObject([
      { tableName: "sales", accountName: "Lee", reason: "entry_needs_owner" },
    ]);
    // Typed in before closing, so the day isn't marked
    expect(day.changedAfterClosing).toBe(false);
  });

  it("marks the day changed after closing for a void the next morning, not for a normal sale after closing (R61)", () => {
    const { saleId } = sell(at("20:00:00"));
    // A normal sale at 10 PM, after the 9 PM closing time
    sell(at("22:00:00"));
    expect(report().changedAfterClosing).toBe(false);

    vi.setSystemTime(manila("2026-09-16T08:00:00"));
    voidSale(gym, saleId, OWNER, "Customer returned it", manila("2026-09-16T08:00:00"));

    const day = report();
    expect(day.changedAfterClosing).toBe(true);
    expect(day.lateChanges).toMatchObject([
      // voidSale voids the payment first, then the sale, each with its audit row
      { tableName: "payments", action: "void", accountName: "Jeyo" },
      { tableName: "sales", action: "void", reason: "Customer returned it" },
    ]);
    // The next day isn't marked: the void belongs to the day of the sale
    expect(report("2026-09-16").changedAfterClosing).toBe(false);
  });

  it("marks a void after the owner's closing time from settings, and not one before it", () => {
    writeSetting(gym, closingTime, "23:00", 1);
    const { saleId } = sell(at("20:00:00"));
    vi.setSystemTime(manila(`${DAY}T22:00:00`));
    voidSale(gym, saleId, OWNER, "Mistake", manila(`${DAY}T22:00:00`));

    expect(dailyReport(gym, DAY, "23:00").changedAfterClosing).toBe(false);
    expect(report().changedAfterClosing).toBe(true);
  });

  it("counts a sale at 11:30 PM toward that day, and one at 12:30 AM toward the next (KTD7)", () => {
    sell(at("23:30:00"));
    sell(normalEntry(LEE, manila("2026-09-16T00:30:00")), 2);

    expect(report().income.salesCentavos).toBe(10000);
    expect(report("2026-09-16").income.salesCentavos).toBe(20000);
  });

  it("shows an earlier day's expiring-soon and low-stock lists as that day showed them", () => {
    // Ana's carried-over date is September 20, so she is expiring soon on the 15th, and one sale
    // leaves 5 drinks, at the low-stock level
    carryOverExpiry(gym, ana, "2026-09-20", OWNER, manila(`${DAY}T07:00:00`));
    sell(at("10:00:00"));
    const before = report();
    expect(before.expiringSoon).toEqual([{ memberId: ana, expiresOn: "2026-09-20" }]);
    expect(before.lowStock).toMatchObject([{ name: "Energy drink", stockCount: 5 }]);

    // The next day she renews and the drinks are restocked
    renew(normalEntry(LEE, manila("2026-09-16T10:00:00")));
    recordRestock(gym, normalEntry(OWNER, manila("2026-09-16T11:00:00")), {
      productId: drink,
      quantity: 10,
      amountPaid: null,
    });

    expect(report()).toEqual(before);
    expect(report("2026-09-16").expiringSoon).toEqual([]);
    expect(report("2026-09-16").lowStock).toEqual([]);
  });
});
