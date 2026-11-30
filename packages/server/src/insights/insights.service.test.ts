// The owner's insights read from real records (R29 to R32): voided visits and sales don't count,
// names come from either database file, and a week of history is not enough. The rules
// themselves are tested with hand-made numbers in packages/domain/src/insights.
import {
  addDays,
  CONSENT_TEXT,
  DEFAULT_INSIGHT_SETTINGS,
  registerMemberSchema,
} from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkInAtDesk, voidCheckIn } from "../checkins/checkin.service.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { registerMember } from "../members/members.service.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { addProduct } from "../sales/products.service.ts";
import { recordSale, voidSale } from "../sales/sales.service.ts";
import { recordRestock } from "../stock/restock.service.ts";
import { ownerInsights } from "./insights.service.ts";

const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const TODAY = "2026-11-30";
const at = (daysAgo: number, time: string) => new Date(`${addDays(TODAY, -daysAgo)}T${time}+08:00`);

describe("ownerInsights", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;

  beforeEach(() => {
    ({ sqlite, db: gym, localOnlyDb: localOnly } = openTestDatabase());
  });

  afterEach(() => {
    sqlite.close();
  });

  // A member whose membership ends in 20 days, registered daysAgo days before today
  function member(name: string, onlineBackup: boolean, daysAgo: number): number {
    const { id } = registerMember(
      gym,
      localOnly,
      registerMemberSchema.parse({
        name,
        phone: "09171234567",
        email: "",
        consentTextVersion: CONSENT_TEXT.version,
        storeOnGymPc: true,
        onlineBackup,
        reminders: false,
      }),
      OWNER,
      at(daysAgo, "06:00:00"),
    );
    carryOverExpiry(gym, id, addDays(TODAY, 20), OWNER, at(daysAgo, "06:00:00"));
    return id;
  }

  function shelfItem(daysAgo: number, stocked: number): number {
    const { id } = addProduct(gym, {
      name: "Energy drink",
      kind: "sealed",
      price: "45",
      lowStockLevel: 5,
      takesAddOns: false,
      needsMember: false,
    });
    recordRestock(gym, normalEntry(OWNER, at(daysAgo, "06:30:00")), {
      productId: id,
      quantity: stocked,
      amountPaid: null,
    });
    return id;
  }

  const visit = (memberId: number, daysAgo: number) => {
    expect(checkInAtDesk(gym, memberId, normalEntry(OWNER, at(daysAgo, "07:00:00")))).toBe(
      "checked_in",
    );
  };
  const sell = (productId: number, daysAgo: number, quantity: number) =>
    recordSale(gym, normalEntry(OWNER, at(daysAgo, "15:00:00")), {
      method: "cash",
      referenceNumber: null,
      lines: [{ productId, quantity, addOnIds: [], memberId: null }],
    }).saleId;

  it("leaves voided visits and voided sales out, and names members from both files", () => {
    // Ana came 3 times a week for 8 weeks, then 3 times in the last 14 days, which is exactly
    // half and so not a drop, until one of those visits is voided
    const ana = member("Ana Cruz", true, 70);
    let drink = 0;
    let ben = 0;
    // Day by day, since each record must be typed in after the one before (the clock guard, KTD7)
    for (let daysAgo = 69; daysAgo >= 0; daysAgo -= 1) {
      if (daysAgo === 40) {
        drink = shelfItem(40, 38);
      }
      // Ben's details are in the local-only file, and he never came in
      if (daysAgo === 30) {
        ben = member("Ben Reyes", false, 30);
      }
      if (daysAgo >= 14 ? [1, 3, 5].includes(daysAgo % 7) : [12, 8, 4].includes(daysAgo)) {
        visit(ana, daysAgo);
      }
      // 2 a day over the last 14 days, today included
      if (daysAgo < 14) {
        sell(drink, daysAgo, 2);
      }
    }
    const rungUpTwice = sell(drink, 0, 5);
    expect(voidSale(gym, rungUpTwice, OWNER, "rang up twice", at(0, "15:30:00"))).toBe("voided");
    const { id: lastVisit } = sqlite.prepare("SELECT max(id) AS id FROM check_ins").get() as {
      id: number;
    };
    expect(voidCheckIn(gym, lastVisit, OWNER, "scanned the wrong card")).toBe("voided");

    const insights = ownerInsights({ gym, localOnly }, DEFAULT_INSIGHT_SETTINGS, TODAY);

    expect(insights.members).toEqual([
      {
        memberId: ana,
        name: "Ana Cruz",
        verdict: "at_risk",
        expiresOn: "2026-12-20",
        daysLeft: 20,
        recentVisits: 2,
        recentDays: 14,
        usualVisits: 24,
        usualDays: 55,
      },
      {
        memberId: ben,
        name: "Ben Reyes",
        verdict: "more_data",
        expiresOn: "2026-12-20",
        daysLeft: 20,
        firstVisitOn: null,
      },
    ]);
    // 2 a day with 10 left: about 5 days. The voided sale's 5 are back on the shelf and not sold
    expect(insights.products).toEqual([
      {
        productId: drink,
        name: "Energy drink",
        stockCount: 10,
        verdict: "restock",
        soldRecently: 28,
        recentDays: 14,
        daysLeft: 5,
        runsOutOn: "2026-12-05",
      },
    ]);
  });

  it("AE8: with one week of check-ins and sales, says more data is needed", () => {
    const ana = member("Ana Cruz", true, 7);
    const drink = shelfItem(7, 50);
    for (let daysAgo = 6; daysAgo >= 0; daysAgo -= 1) {
      visit(ana, daysAgo);
      sell(drink, daysAgo, 2);
    }

    const insights = ownerInsights({ gym, localOnly }, DEFAULT_INSIGHT_SETTINGS, TODAY);

    expect(insights.members).toEqual([
      expect.objectContaining({
        name: "Ana Cruz",
        verdict: "more_data",
        firstVisitOn: "2026-11-24",
      }),
    ]);
    expect(insights.products).toEqual([
      expect.objectContaining({ verdict: "more_data", trackedSince: "2026-11-23" }),
    ]);
  });

  it("shows nothing to check before anything is recorded", () => {
    expect(ownerInsights({ gym, localOnly }, DEFAULT_INSIGHT_SETTINGS, TODAY)).toEqual({
      today: TODAY,
      rules: DEFAULT_INSIGHT_SETTINGS,
      members: [],
      products: [],
    });
  });
});
