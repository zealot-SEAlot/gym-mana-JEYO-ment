// Renewals saved through the U6 entry contract, their void, and their back-entry (R7, R11, R47,
// R48, R60, KTD19). The dating rules themselves are in domain expiry.test.ts.
import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { listMembers, registerMember } from "../members/members.service.ts";
import { normalEntry } from "../payments/entry-context.ts";
import type { EntryContext } from "../payments/entry-context.ts";
import { addPlan, editPlan } from "../plans/plans.service.ts";
import type { Plan } from "../plans/plans.service.ts";
import { carryOverExpiry, expiryOf, renewMember, voidRenewal } from "./ledger.ts";

const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const STAFF = { accountId: 2, role: "staff", displayName: "Lee" } as const;
const MONTHLY = { name: "Monthly", price: "800", length: 1, lengthUnit: "month" } as const;
const CASH = { method: "cash", referenceNumber: null } as const;

// 10:00 AM in Manila on a day, as the time the clock shows
const at = (manilaDay: string, hour = 10) =>
  new Date(`${manilaDay}T${String(hour).padStart(2, "0")}:00:00+08:00`);

describe("renewals", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let memberId: number;
  let monthly: Plan;

  beforeEach(() => {
    const opened = openTestDatabase();
    ({ sqlite, db: gym, localOnlyDb: localOnly } = opened);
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
    memberId = registerMember(gym, localOnly, form, OWNER, at("2026-09-01")).id;
    monthly = addPlan(gym, MONTHLY) as Plan;
  });

  afterEach(() => {
    sqlite.close();
  });

  const renew = (context: EntryContext, plan = monthly, payment: object = CASH) =>
    renewMember(gym, context, { memberId, planId: plan.id, ...CASH, ...payment });

  const rows = (sql: string) => sqlite.prepare(sql).all();

  it("saves the payment and the renewal with the plan's copies, and extends the expiry (AE3)", () => {
    carryOverExpiry(gym, memberId, "2026-09-30", OWNER, at("2026-09-01"));

    expect(renew(normalEntry(STAFF, at("2026-09-25")))).toEqual({
      renewalId: 1,
      paymentId: 1,
      expiresOn: "2026-10-30",
    });
    expect(
      rows(
        "SELECT plan_length, plan_length_unit, plan_price_centavos, manila_date, entered_by_name, payment_id FROM renewals",
      ),
    ).toEqual([
      {
        plan_length: 1,
        plan_length_unit: "month",
        plan_price_centavos: 80000,
        manila_date: "2026-09-25",
        entered_by_name: "Lee",
        payment_id: 1,
      },
    ]);
    expect(rows("SELECT kind, amount_centavos, method FROM payments")).toEqual([
      { kind: "membership", amount_centavos: 80000, method: "cash" },
    ]);
  });

  it("starts a never-active member on the payment day", () => {
    expect(renew(normalEntry(STAFF, at("2026-09-15"))).expiresOn).toBe("2026-10-15");
  });

  it("keeps an existing member's expiry and past amounts when the owner changes the plan (R7, R60)", () => {
    renew(normalEntry(STAFF, at("2026-09-15")));
    editPlan(gym, monthly.id, { ...MONTHLY, price: "900", length: 2, retired: false });

    expect(expiryOf(gym, memberId)).toBe("2026-10-15");
    expect(rows("SELECT amount_centavos FROM payments")).toEqual([{ amount_centavos: 80000 }]);
    // The next renewal uses the new price and length: two months from October 15
    renew(normalEntry(STAFF, at("2026-10-10")));
    expect(expiryOf(gym, memberId)).toBe("2026-12-15");
    expect(rows("SELECT amount_centavos FROM payments ORDER BY id")).toEqual([
      { amount_centavos: 80000 },
      { amount_centavos: 90000 },
    ]);
  });

  it("refuses a retired plan, and members on it keep their dates (R60)", () => {
    renew(normalEntry(STAFF, at("2026-09-15")));
    editPlan(gym, monthly.id, { ...MONTHLY, retired: true });

    expect(() => renew(normalEntry(STAFF, at("2026-10-01")))).toThrow("plan_retired");
    expect(expiryOf(gym, memberId)).toBe("2026-10-15");
    expect(rows("SELECT count(*) AS n FROM payments")).toEqual([{ n: 1 }]);
  });

  it("refuses a plan or member that doesn't exist, and an erased member", () => {
    expect(() => renew(normalEntry(STAFF, at("2026-09-15")), { ...monthly, id: 99 })).toThrow(
      "plan_not_found",
    );
    sqlite.exec("UPDATE members SET erased = 1, code = NULL");
    expect(() => renew(normalEntry(STAFF, at("2026-09-15")))).toThrow("member_not_found");
  });

  it("saves neither the renewal nor the payment when the reference number is on file", () => {
    const gcash = { method: "gcash", referenceNumber: "1023 456 789" };
    renew(normalEntry(STAFF, at("2026-09-15")), monthly, gcash);

    expect(() => renew(normalEntry(STAFF, at("2026-09-16")), monthly, gcash)).toThrow(
      "reference_on_file",
    );
    expect(rows("SELECT count(*) AS n FROM renewals")).toEqual([{ n: 1 }]);
    expect(rows("SELECT count(*) AS n FROM payments")).toEqual([{ n: 1 }]);
  });

  describe("back-entry (R48, KTD19)", () => {
    it("AE12: a paper renewal from 5:00 PM on the expiry day, typed in the next morning, is on time", () => {
      carryOverExpiry(gym, memberId, "2026-09-30", OWNER, at("2026-09-01"));
      const paper: EntryContext = {
        by: STAFF,
        mode: "after_outage",
        occurredAt: at("2026-09-30", 17),
        enteredAt: at("2026-10-01", 9),
      };

      expect(renew(paper).expiresOn).toBe("2026-10-30");
      expect(rows("SELECT manila_date, entry_mode FROM renewals")).toEqual([
        { manila_date: "2026-09-30", entry_mode: "after_outage" },
      ]);
      // One back_entry audit row for the payment and one for the renewal (KTD9)
      expect(rows("SELECT table_name, action FROM audit_log WHERE action = 'back_entry'")).toEqual([
        { table_name: "payments", action: "back_entry" },
        { table_name: "renewals", action: "back_entry" },
      ]);
    });

    it("refuses a staff back-entry from 30 hours ago and saves nothing", () => {
      const old: EntryContext = {
        by: STAFF,
        mode: "after_outage",
        occurredAt: at("2026-09-14", 4),
        enteredAt: at("2026-09-15", 10),
      };

      expect(() => renew(old)).toThrow("entry_needs_owner");
      expect(rows("SELECT count(*) AS n FROM payments")).toEqual([{ n: 0 }]);
      expect(rows("SELECT count(*) AS n FROM renewals")).toEqual([{ n: 0 }]);
    });
  });

  describe("void (R41, R47)", () => {
    it("AE11: voiding the September 25 renewal makes October 28 late, moving the expiry to November 28", () => {
      carryOverExpiry(gym, memberId, "2026-09-30", OWNER, at("2026-09-01"));
      const { renewalId } = renew(normalEntry(STAFF, at("2026-09-25")));
      renew(normalEntry(STAFF, at("2026-10-28")));
      expect(expiryOf(gym, memberId)).toBe("2026-11-30");

      expect(voidRenewal(gym, renewalId, OWNER, "Paid twice by mistake")).toBe("voided");

      expect(expiryOf(gym, memberId)).toBe("2026-11-28");
      expect(rows("SELECT id, voided FROM payments ORDER BY id")).toEqual([
        { id: 1, voided: 1 },
        { id: 2, voided: 0 },
      ]);
      expect(rows("SELECT table_name, action, reason, record_manila_date FROM audit_log")).toEqual([
        {
          table_name: "carried_over_expiries",
          action: "carry_over",
          reason: null,
          record_manila_date: "2026-09-01",
        },
        {
          table_name: "renewals",
          action: "void",
          reason: "Paid twice by mistake",
          record_manila_date: "2026-09-25",
        },
        {
          table_name: "payments",
          action: "void",
          reason: "Paid twice by mistake",
          record_manila_date: "2026-09-25",
        },
      ]);
    });

    it("does nothing the second time, and answers not found for a renewal that doesn't exist", () => {
      const { renewalId } = renew(normalEntry(STAFF, at("2026-09-15")));
      voidRenewal(gym, renewalId, OWNER, "Wrong member");

      expect(voidRenewal(gym, renewalId, OWNER, "Wrong member")).toBe("already_voided");
      expect(voidRenewal(gym, 99, OWNER, "Wrong member")).toBe("renewal_not_found");
      expect(rows("SELECT count(*) AS n FROM audit_log WHERE action = 'void'")).toEqual([{ n: 2 }]);
      expect(expiryOf(gym, memberId)).toBeNull();
    });

    it("leaves a renewal out of the replay when only its payment was voided", () => {
      renew(normalEntry(STAFF, at("2026-09-15")));
      sqlite.exec("UPDATE payments SET voided = 1");

      expect(expiryOf(gym, memberId)).toBeNull();
    });
  });

  describe("member list (R10, R12)", () => {
    it("shows each member's expiry and status for a day, reading names from either file", () => {
      renew(normalEntry(STAFF, at("2026-09-15")));
      const declined = registerMemberSchema.parse({
        name: "Ben Reyes",
        phone: "09181234567",
        email: "",
        consentTextVersion: CONSENT_TEXT.version,
        storeOnGymPc: true,
        onlineBackup: false,
        reminders: false,
      });
      const ben = registerMember(gym, localOnly, declined, OWNER, at("2026-09-16")).id;

      expect(listMembers(gym, localOnly, "2026-10-10")).toEqual([
        { id: memberId, name: "Ana Cruz", expiresOn: "2026-10-15", status: "expiring_soon" },
        { id: ben, name: "Ben Reyes", expiresOn: null, status: "expired" },
      ]);
    });

    it("shows an earlier day as it was then, not with today's renewals", () => {
      renew(normalEntry(STAFF, at("2026-09-15")));
      renew(normalEntry(STAFF, at("2026-10-12")));

      // On October 10 the second renewal hadn't happened, so October 15 was 5 days away
      expect(listMembers(gym, localOnly, "2026-10-10")).toMatchObject([
        { expiresOn: "2026-10-15", status: "expiring_soon" },
      ]);
      expect(listMembers(gym, localOnly, "2026-10-12")).toMatchObject([
        { expiresOn: "2026-11-15", status: "active" },
      ]);
      // Before she registered, she isn't on the list at all
      expect(listMembers(gym, localOnly, "2026-08-31")).toEqual([]);
    });
  });
});
