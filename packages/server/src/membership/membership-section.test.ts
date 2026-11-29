// The domain's membership report section (U7 plan step 5) against a real gym database. It lives
// here because the domain package has no database to test with.
import { membershipSection } from "@jeyos/domain";
import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { registerMember } from "../members/members.service.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { addPlan } from "../plans/plans.service.ts";
import { carryOverExpiry, renewMember, voidRenewal } from "./ledger.ts";

const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const at = (manilaDay: string) => new Date(`${manilaDay}T10:00:00+08:00`);

describe("membershipSection", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let ana: number;
  let ben: number;

  beforeEach(() => {
    const opened = openTestDatabase();
    ({ sqlite, db: gym } = opened);
    const member = (name: string) =>
      registerMember(
        gym,
        opened.localOnlyDb,
        registerMemberSchema.parse({
          name,
          phone: "09171234567",
          email: "",
          consentTextVersion: CONSENT_TEXT.version,
          storeOnGymPc: true,
          onlineBackup: true,
          reminders: false,
        }),
        OWNER,
        at("2026-09-01"),
      ).id;
    ana = member("Ana Cruz");
    ben = member("Ben Reyes");
    addPlan(gym, { name: "Monthly", price: "800", length: 1, lengthUnit: "month" });
  });

  afterEach(() => {
    sqlite.close();
  });

  const renew = (memberId: number, day: string, payment: object = {}) =>
    renewMember(gym, normalEntry(OWNER, at(day)), {
      memberId,
      planId: 1,
      method: "cash",
      referenceNumber: null,
      ...payment,
    });

  it("lists a day's renewals and their income, leaving out carried-over dates and voids", () => {
    carryOverExpiry(gym, ben, "2026-10-01", OWNER, at("2026-09-15"));
    renew(ana, "2026-09-15", { method: "gcash", referenceNumber: "1023 456 789" });
    const { renewalId } = renew(ben, "2026-09-15");
    voidRenewal(gym, renewalId, OWNER, "Wrong member");

    const section = membershipSection(gym, "2026-09-15");

    expect(section.incomeCentavos).toBe(80000);
    expect(section.renewals).toEqual([
      {
        renewalId: 1,
        memberId: ana,
        planName: "Monthly",
        planLength: 1,
        planLengthUnit: "month",
        amountCentavos: 80000,
        method: "gcash",
        referenceNumber: "1023 456 789",
        occurredAt: at("2026-09-15").toISOString(),
        entryMode: "normal",
        enteredByName: "Jeyo",
      },
    ]);
    expect(membershipSection(gym, "2026-09-16").renewals).toEqual([]);
  });

  it("gives the expiring-soon list an earlier day showed, not today's", () => {
    // Ana expires October 15; Ben's carried-over date is October 20
    renew(ana, "2026-09-15");
    carryOverExpiry(gym, ben, "2026-10-20", OWNER, at("2026-09-15"));
    // Ana renews on October 12, after the day we look back at
    renew(ana, "2026-10-12");

    expect(membershipSection(gym, "2026-10-10").expiringSoon).toEqual([
      { memberId: ana, expiresOn: "2026-10-15" },
    ]);
    expect(membershipSection(gym, "2026-10-13").expiringSoon).toEqual([
      { memberId: ben, expiresOn: "2026-10-20" },
    ]);
  });
});
