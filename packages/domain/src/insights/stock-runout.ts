// When each shelf item will run out, from its recent sales (R31, R32, KTD12, U15). Days of stock
// left are the stock count divided by the average sold a day over the recent days. An item is
// flagged to restock at its reorder point: when it will last the owner's restock days or fewer,
// which is the same as stock at or below daily sales times those days. Pure: no database, so the
// online service can run it too (KTD16). The history it reads comes from history.ts.
import { addDays, daysBetween } from "@jeyos/shared";
import type { InsightSettings } from "@jeyos/shared";

/** One shelf item's stock and sales, as history.ts reads them. */
export interface ShelfHistory {
  // Its stock count at the end of today, which can be below zero (R23)
  stockCount: number;
  // The Manila day of its first stock movement, normally its first restock, or null when it has
  // none. Its sales history counts from here, so an item that sits unsold still gets an answer
  trackedSince: string | null;
  // Units sold in the recent days, today included. Voided sales are left out
  soldRecently: number;
}

/** What the rule found, with the numbers behind it, so the screen can say why (R31). */
export type StockRunout =
  // Tracked for fewer than the recent days, so its sales rate isn't known yet (R32)
  | { verdict: "more_data"; trackedSince: string | null }
  // Nothing sold in the recent days, so no run-out day can be predicted
  | { verdict: "not_selling"; recentDays: number }
  | {
      verdict: "restock" | "enough";
      soldRecently: number;
      recentDays: number;
      // Days of stock left at the recent rate: 0 when none is left
      daysLeft: number;
      // The day it runs out at that rate: today when none is left
      runsOutOn: string;
    };

/** The rule for one shelf item on a Manila day. */
export function stockRunout(
  item: ShelfHistory,
  today: string,
  rules: InsightSettings,
): StockRunout {
  const { stockCount, trackedSince, soldRecently } = item;
  const { recentDays, reorderDays } = rules;
  // Today counts, so an item first stocked 13 days ago has 14 days of sales history
  if (trackedSince === null || daysBetween(trackedSince, today) + 1 < recentDays) {
    return { verdict: "more_data", trackedSince };
  }
  // None on the shelf: restock it, however few were sold while there were some
  if (stockCount <= 0) {
    return { verdict: "restock", soldRecently, recentDays, daysLeft: 0, runsOutOn: today };
  }
  if (soldRecently === 0) {
    return { verdict: "not_selling", recentDays };
  }
  const daysLeft = (stockCount * recentDays) / soldRecently;
  return {
    // stock <= sold a day × restock days, multiplied out so no rounding decides a tie: exactly at
    // the reorder point is time to restock
    verdict: stockCount * recentDays <= reorderDays * soldRecently ? "restock" : "enough",
    soldRecently,
    recentDays,
    daysLeft,
    runsOutOn: addDays(today, Math.floor(daysLeft)),
  };
}
