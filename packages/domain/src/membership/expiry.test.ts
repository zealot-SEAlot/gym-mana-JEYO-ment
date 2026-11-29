import { describe, expect, it } from "vitest";

import { expiryDate, isActiveOn } from "./expiry.ts";
import type { LedgerRenewal } from "./expiry.ts";

// A Monthly renewal paid on a Manila day, at 10:00 AM Manila time (02:00 UTC). id gives the row order
function monthly(manilaDate: string, id = 1, months = 1): LedgerRenewal {
  return {
    id,
    occurredAt: `${manilaDate}T02:00:00.000Z`,
    manilaDate,
    planLength: months,
    planLengthUnit: "month",
  };
}

function days(manilaDate: string, length: number, id = 1): LedgerRenewal {
  return { ...monthly(manilaDate, id), planLength: length, planLengthUnit: "day" };
}

// The expiry after a carried-over date and these renewals
const replay = (carriedOverExpiresOn: string | null, ...renewals: LedgerRenewal[]) =>
  expiryDate({ carriedOverExpiresOn, renewals });

describe("expiry", () => {
  it("starts from the owner's carried-over date", () => {
    expect(replay("2026-10-30")).toBe("2026-10-30");
  });

  it("gives no expiry to a member with nothing in their ledger", () => {
    expect(replay(null)).toBeNull();
  });

  describe("renewals (R11, R55, KTD7)", () => {
    it("AE3: renewing early on September 25 extends from September 30 to October 30", () => {
      expect(replay("2026-09-30", monthly("2026-09-25"))).toBe("2026-10-30");
    });

    it("AE3: renewing late on October 5 starts from that day and gives November 5", () => {
      expect(replay("2026-09-30", monthly("2026-10-05"))).toBe("2026-11-05");
    });

    it("AE14: renewing on January 30 with expiry on January 31, 2027 gives February 28", () => {
      expect(replay("2027-01-31", monthly("2027-01-30"))).toBe("2027-02-28");
    });

    it("AE16: the next on-time renewal after a clamped February 28 returns to March 31", () => {
      expect(replay("2027-01-31", monthly("2027-01-30", 1), monthly("2027-02-27", 2))).toBe(
        "2027-03-31",
      );
    });

    it("starts a new run on a late renewal: March 5 gives April 5, and then May 5", () => {
      expect(replay("2027-01-31", monthly("2027-03-05"))).toBe("2027-04-05");
      expect(replay("2027-01-31", monthly("2027-03-05", 1), monthly("2027-04-01", 2))).toBe(
        "2027-05-05",
      );
    });

    it("counts a renewal paid on the expiry day itself as on time", () => {
      expect(replay("2026-09-30", monthly("2026-09-30"))).toBe("2026-10-30");
    });

    it("starts a member with no expiry yet on the payment date", () => {
      expect(replay(null, monthly("2026-09-15"))).toBe("2026-10-15");
    });

    it("adds a 3-month plan as three months of the same run", () => {
      expect(replay("2027-01-31", monthly("2027-01-20", 1, 3))).toBe("2027-04-30");
      // Then one more month from January 31 is May 31, not April 30 plus a month
      expect(replay("2027-01-31", monthly("2027-01-20", 1, 3), monthly("2027-04-29", 2))).toBe(
        "2027-05-31",
      );
    });

    it("adds a plan in days from the expiry, and starts a new run after it", () => {
      expect(replay("2027-01-31", days("2027-01-30", 7))).toBe("2027-02-07");
      // The next monthly renewal counts from February 7, not from January 31
      expect(replay("2027-01-31", days("2027-01-30", 7, 1), monthly("2027-02-01", 2))).toBe(
        "2027-03-07",
      );
    });

    it("adds a plan in days from the payment date when late", () => {
      expect(replay("2026-09-30", days("2026-10-05", 30))).toBe("2026-11-04");
    });

    it("AE11: without the September 25 renewal, an October 28 renewal is late", () => {
      const september25 = monthly("2026-09-25", 1);
      const october28 = monthly("2026-10-28", 2);
      expect(replay("2026-09-30", september25, october28)).toBe("2026-11-30");
      // What voiding September 25 leaves: the replay reads only non-voided renewals (R47)
      expect(replay("2026-09-30", october28)).toBe("2026-11-28");
    });

    it("AE12: a paper renewal from 5:00 PM on the expiry day counts on time", () => {
      // 5:00 PM on September 30 in Manila is 09:00 UTC; it was typed in the next morning
      const paper = { ...monthly("2026-09-30"), occurredAt: "2026-09-30T09:00:00.000Z" };
      expect(replay("2026-09-30", paper)).toBe("2026-10-30");
    });

    it("replays by original time, whatever order the records arrive in", () => {
      // A back-entered renewal from September 25 arrives after the October 28 one
      expect(replay("2026-09-30", monthly("2026-10-28", 2), monthly("2026-09-25", 3))).toBe(
        "2026-11-30",
      );
    });

    it("replays two renewals with the same original time in row order, the same every time", () => {
      // Same moment: row 1 is a 7-day plan, row 2 a month. Row order: 7 days, then a new monthly run
      const week = days("2026-09-25", 7, 1);
      const month = monthly("2026-09-25", 2);
      const forward = replay("2026-09-30", week, month);
      expect(forward).toBe("2026-11-07");
      expect(replay("2026-09-30", month, week)).toBe(forward);
      expect(replay("2026-09-30", week, month)).toBe(forward);
    });
  });

  it.each([
    ["the day before", "2026-10-29", true],
    ["the expiry day itself", "2026-10-30", true],
    ["the day after", "2026-10-31", false],
    ["a later month", "2026-11-01", false],
    ["a later year with a smaller month", "2027-01-15", false],
  ])("with expiry on October 30, counts %s as active: %s", (_label, day, active) => {
    expect(isActiveOn("2026-10-30", day)).toBe(active);
  });

  it("never counts a member with no expiry as active", () => {
    expect(isActiveOn(null, "2026-10-30")).toBe(false);
  });
});
