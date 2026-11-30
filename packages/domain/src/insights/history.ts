// Reads the history the owner's insights need from the gym database, and runs the two rules on
// it (R29 to R32, KTD12, U15). It reuses the expiry replay (ledgersOf), the daily report's sales
// section (salesSection), and stock on a day (stockOn), so insights count a voided renewal, sale,
// or visit the same way every other screen does: not at all. Read-only, on the gym PC without
// internet (R29). No names: they may live in the local-only file, so the server adds them.
import { addDays } from "@jeyos/shared";
import type { InsightSettings } from "@jeyos/shared";
import { and, eq, gte, isNotNull, lte, min } from "drizzle-orm";

import { expiryDate } from "../membership/expiry.ts";
import { ledgersOf } from "../membership/ledgers.ts";
import type { GymReader } from "../membership/ledgers.ts";
import { salesSection, stockOn } from "../reports/sales-section.ts";
import { checkIns } from "../schema/checkins.ts";
import { stockMovements } from "../schema/stock.ts";
import { renewalRisk } from "./renewal-risk.ts";
import { stockRunout } from "./stock-runout.ts";

/**
 * Each member whose membership ends within the owner's window, with what the renewal-risk rule
 * found, soonest expiry first. Members who have expired, or end later, are left out.
 */
export function renewalRisks(gym: GymReader, today: string, rules: InsightSettings) {
  // A member's visits that weren't voided, by desk or door. Day passes have no member
  const memberVisits = and(
    isNotNull(checkIns.memberId),
    eq(checkIns.voided, false),
    lte(checkIns.manilaDate, today),
  );
  const firstVisits = new Map(
    gym
      .select({ memberId: checkIns.memberId, firstVisitOn: min(checkIns.manilaDate) })
      .from(checkIns)
      .where(memberVisits)
      .groupBy(checkIns.memberId)
      .all()
      .map(({ memberId, firstVisitOn }) => [memberId, firstVisitOn]),
  );
  // Only the recent days and the usual weeks before them matter to the rule
  const from = addDays(today, -(rules.recentDays - 1) - rules.usualWeeks * 7);
  const visitDays = new Map<number, string[]>();
  for (const { memberId, manilaDate } of gym
    .selectDistinct({ memberId: checkIns.memberId, manilaDate: checkIns.manilaDate })
    .from(checkIns)
    .where(and(memberVisits, gte(checkIns.manilaDate, from)))
    .all()) {
    // memberVisits keeps only rows with a member
    visitDays.set(memberId!, [...(visitDays.get(memberId!) ?? []), manilaDate]);
  }

  return [...ledgersOf(gym, { asOf: today })]
    .flatMap(([memberId, ledger]) => {
      const risk = renewalRisk(
        {
          expiresOn: expiryDate(ledger),
          firstVisitOn: firstVisits.get(memberId) ?? null,
          visitDays: visitDays.get(memberId) ?? [],
        },
        today,
        rules,
      );
      return risk === null ? [] : [{ memberId, ...risk }];
    })
    .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn) || a.memberId - b.memberId);
}

/**
 * Each shelf item that isn't retired, with what the stock run-out rule found, in name order.
 * Menu items like shakes have no stock count, so they are left out (R25).
 */
export function stockRunouts(gym: GymReader, today: string, rules: InsightSettings) {
  // ponytail: reads the daily report's sales section once per recent day, about 28 small queries
  // for 14 days. Add one grouped query if the owner ever widens the window a lot
  const sold = new Map<number, number>();
  for (let back = 0; back < rules.recentDays; back += 1) {
    for (const { productId, quantity } of salesSection(gym, addDays(today, -back)).products) {
      sold.set(productId, (sold.get(productId) ?? 0) + quantity);
    }
  }
  const trackedSince = new Map(
    gym
      .select({ productId: stockMovements.productId, since: min(stockMovements.manilaDate) })
      .from(stockMovements)
      .where(lte(stockMovements.manilaDate, today))
      .groupBy(stockMovements.productId)
      .all()
      .map(({ productId, since }) => [productId, since]),
  );

  return stockOn(gym, today).map(({ productId, name, stockCount }) => ({
    productId,
    name,
    stockCount,
    ...stockRunout(
      {
        stockCount,
        trackedSince: trackedSince.get(productId) ?? null,
        soldRecently: sold.get(productId) ?? 0,
      },
      today,
      rules,
    ),
  }));
}
