// Typing in the paper log against a real test database (U13). The R48 window itself is tested in
// entry-context.test.ts and each owning service's dating in its own tests; these prove the paper
// records reach those services with an after-outage context, and that every refusal is listed.
import { dailyReport, possibleDoublePayments } from "@jeyos/domain";
import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { scanAtDoor } from "../checkins/checkin.service.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { carryOverExpiry, renewMember, voidRenewal } from "../membership/ledger.ts";
import { registerMember } from "../members/members.service.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { addPlan } from "../plans/plans.service.ts";
import { addProduct } from "../sales/products.service.ts";
import {
  backEnterCheckIn,
  backEnterDayPass,
  backEnterRenewal,
  backEnterSale,
  renewalPreview,
} from "./back-entry.service.ts";

// Times in Manila, which is 8 hours ahead of UTC
const manila = (dayAndTime: string) => new Date(`${dayAndTime}:00+08:00`);
const OWNER = { accountId: 1, displayName: "Jeyo", role: "owner" as const };
const LEE = { accountId: 2, displayName: "Lee", role: "staff" as const };
const CASH = { method: "cash" as const, referenceNumber: null };

describe("back-entry service", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let anaId: number;
  let anaCode: string;
  let drink: number;

  beforeEach(() => {
    ({ sqlite, db: gym, localOnlyDb: localOnly } = openTestDatabase());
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
    const registered = manila("2026-09-01T09:00");
    ({ id: anaId, code: anaCode } = registerMember(gym, localOnly, form, OWNER, registered));
    carryOverExpiry(gym, anaId, "2026-09-30", OWNER, registered);
    addPlan(gym, { name: "Monthly", price: "800", length: 1, lengthUnit: "month" });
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

  const rows = (query: string) => sqlite.prepare(query).all();
  // The refused paper records U11's daily report lists for a day: its back_entry_refused rows
  const refusedOn = (day: string) =>
    (
      sqlite
        .prepare(
          "SELECT table_name, account_name, reason, after_json FROM audit_log WHERE action = 'back_entry_refused' AND record_manila_date = ? AND row_id IS NULL ORDER BY id",
        )
        .all(day) as {
        table_name: string;
        account_name: string;
        reason: string;
        after_json: string;
      }[]
    ).map((row) => ({
      tableName: row.table_name,
      triedByName: row.account_name,
      reason: row.reason,
      paper: JSON.parse(row.after_json) as unknown,
    }));

  it("AE10: a 7:00 AM paper check-in entered at 9:00 AM counts at 7:00 AM that day, and the later door scan is refused", async () => {
    backEnterCheckIn(gym, LEE, manila("2026-09-15T09:00"), {
      memberId: anaId,
      occurredAt: "2026-09-15T07:00",
    });

    expect(
      rows("SELECT occurred_at, manila_date, entry_mode, entered_by_name FROM check_ins"),
    ).toEqual([
      {
        occurred_at: manila("2026-09-15T07:00").toISOString(),
        manila_date: "2026-09-15",
        entry_mode: "after_outage",
        entered_by_name: "Lee",
      },
    ]);
    const deviceId = Number(
      sqlite
        .prepare(
          "INSERT INTO devices (token_hash, csrf_token, paired_at) VALUES (?, 'csrf', '2026-09-01T00:00:00.000Z')",
        )
        .run("a".repeat(64)).lastInsertRowid,
    );
    const { result } = await scanAtDoor(
      gym,
      localOnly,
      "no-photos",
      { deviceId, scannedValue: anaCode, address: "::1" },
      manila("2026-09-15T10:00"),
    );
    expect(result.reason).toBe("already_used_today");
  });

  it("refuses and lists a paper check-in for a member who already used that day's scan", () => {
    const paperVisit = { memberId: anaId, occurredAt: "2026-09-15T07:00" };
    backEnterCheckIn(gym, LEE, manila("2026-09-15T09:00"), paperVisit);

    expect(() => {
      backEnterCheckIn(gym, LEE, manila("2026-09-15T09:05"), paperVisit);
    }).toThrow("already_used_today");
    expect(refusedOn("2026-09-15")).toEqual([
      {
        tableName: "check_ins",
        triedByName: "Lee",
        reason: "already_used_today",
        paper: { memberId: anaId, occurredAt: manila("2026-09-15T07:00").toISOString() },
      },
    ]);
    expect(rows("SELECT id FROM check_ins")).toHaveLength(1);
  });

  it("AE12: a paper renewal from 5:00 PM on September 30, entered at 9:00 AM on October 1, is on time and gives October 30", () => {
    const paper = { memberId: anaId, planId: 1, ...CASH, occurredAt: "2026-09-30T17:00" };

    expect(renewalPreview(gym, paper)).toEqual({
      expiresBefore: "2026-09-30",
      expiresAfter: "2026-10-30",
      paidSince: false,
    });
    expect(backEnterRenewal(gym, LEE, manila("2026-10-01T09:00"), paper)).toMatchObject({
      expiresOn: "2026-10-30",
    });
    expect(rows("SELECT manila_date, entry_mode FROM payments")).toEqual([
      { manila_date: "2026-09-30", entry_mode: "after_outage" },
    ]);
    expect(possibleDoublePayments(gym, "2026-09-30")).toEqual([]);
  });

  it("shows the expiry before and after, and flags a possible double payment, when the member paid again before the paper renewal was typed in", () => {
    // The member came back the next morning and paid again at the desk, before anyone typed in the
    // paper renewal from the night before
    const { renewalId: deskRenewal } = renewMember(
      gym,
      normalEntry(LEE, manila("2026-10-01T08:00")),
      { memberId: anaId, planId: 1, ...CASH },
    );
    const paper = { memberId: anaId, planId: 1, ...CASH, occurredAt: "2026-09-30T17:00" };

    expect(renewalPreview(gym, paper)).toEqual({
      expiresBefore: "2026-11-01",
      expiresAfter: "2026-11-30",
      paidSince: true,
    });
    const { renewalId } = backEnterRenewal(gym, LEE, manila("2026-10-01T09:00"), paper);

    expect(possibleDoublePayments(gym, "2026-09-30")).toEqual([
      {
        renewalId,
        memberId: anaId,
        occurredAt: manila("2026-09-30T17:00").toISOString(),
        laterRenewalId: deskRenewal,
        laterOccurredAt: manila("2026-10-01T08:00").toISOString(),
      },
    ]);
    // The daily report shows the same pair, for the owner to check (U11)
    expect(dailyReport(gym, "2026-09-30", "21:00").possibleDoublePayments).toHaveLength(1);
    // The owner voids the second payment, and the flag goes on its own (R61)
    voidRenewal(gym, deskRenewal, OWNER, "Paid twice");
    expect(possibleDoublePayments(gym, "2026-09-30")).toEqual([]);
  });

  it("AE13: refuses and lists a staff paper sale from 30 hours ago, and takes the owner's", () => {
    const paper = {
      ...CASH,
      lines: [{ productId: drink, quantity: 1, addOnIds: [], memberId: null }],
    };
    const occurredAt = "2026-11-24T10:00";
    const thirtyHoursLater = manila("2026-11-25T16:00");

    expect(() => backEnterSale(gym, LEE, thirtyHoursLater, { ...paper, occurredAt })).toThrow(
      "entry_needs_owner",
    );
    expect(rows("SELECT id FROM sales")).toEqual([]);
    expect(refusedOn("2026-11-24")).toMatchObject([
      { tableName: "sales", triedByName: "Lee", reason: "entry_needs_owner", paper },
    ]);

    backEnterSale(gym, OWNER, thirtyHoursLater, { ...paper, occurredAt });
    expect(rows("SELECT manila_date, entry_mode, entered_by_name FROM sales")).toEqual([
      { manila_date: "2026-11-24", entry_mode: "after_outage", entered_by_name: "Jeyo" },
    ]);
  });

  it("refuses and lists a paper record with a time in the future", () => {
    expect(() =>
      backEnterDayPass(gym, OWNER, manila("2026-09-15T09:00"), {
        ...CASH,
        occurredAt: "2026-09-15T11:00",
      }),
    ).toThrow("entry_in_future");
    expect(refusedOn("2026-09-15")).toMatchObject([
      { tableName: "day_passes", triedByName: "Jeyo", reason: "entry_in_future" },
    ]);
  });

  it("sells a paper day pass good on the paper's day, with its back_entry audit rows", () => {
    expect(
      backEnterDayPass(gym, LEE, manila("2026-09-16T09:00"), {
        ...CASH,
        occurredAt: "2026-09-15T16:00",
      }),
    ).toMatchObject({ validOn: "2026-09-15" });
    expect(
      rows("SELECT table_name FROM audit_log WHERE action = 'back_entry' ORDER BY id"),
    ).toEqual([{ table_name: "payments" }, { table_name: "day_passes" }]);
  });

  it("does not list a refusal that isn't about the paper record, like a PC clock that went back (KTD7)", () => {
    backEnterCheckIn(gym, LEE, manila("2026-09-15T09:00"), {
      memberId: anaId,
      occurredAt: "2026-09-15T07:00",
    });

    expect(() =>
      backEnterDayPass(gym, LEE, manila("2026-09-15T08:00"), {
        ...CASH,
        occurredAt: "2026-09-15T07:30",
      }),
    ).toThrow("clock_behind");
    expect(refusedOn("2026-09-15")).toEqual([]);
  });

  it("previews nothing for a member or plan that isn't there", () => {
    const paper = { memberId: anaId, planId: 1, occurredAt: "2026-09-30T17:00" };
    expect(() => renewalPreview(gym, { ...paper, memberId: 99 })).toThrow("member_not_found");
    expect(() => renewalPreview(gym, { ...paper, planId: 99 })).toThrow("plan_not_found");
  });
});
