import { DEFAULT_INSIGHT_SETTINGS } from "@jeyos/shared";
import { describe, expect, it } from "vitest";

import { stockRunout } from "./stock-runout.ts";

const TODAY = "2026-11-30";
const RULES = DEFAULT_INSIGHT_SETTINGS;
// First stocked 13 days before today: 14 days of sales history with today
const TWO_WEEKS_AGO = "2026-11-17";

function runout(
  stockCount: number,
  soldRecently: number,
  trackedSince: string | null = TWO_WEEKS_AGO,
) {
  return stockRunout({ stockCount, trackedSince, soldRecently }, TODAY, RULES);
}

describe("stockRunout (R31, KTD12)", () => {
  it("gives a product selling 2 a day with 10 in stock about 5 days left, so restock it", () => {
    expect(runout(10, 28)).toEqual({
      verdict: "restock",
      soldRecently: 28,
      recentDays: 14,
      daysLeft: 5,
      runsOutOn: "2026-12-05",
    });
  });

  it("leaves a product alone when it lasts longer than the 7 restock days", () => {
    // 1 a day with 20 in stock: 20 days left
    expect(runout(20, 14)).toMatchObject({ verdict: "enough", daysLeft: 20 });
  });

  it("flags restocking exactly at the reorder point", () => {
    // 1 a day with 7 in stock: 7 days left, the owner's 7 restock days
    expect(runout(7, 14)).toMatchObject({ verdict: "restock", daysLeft: 7 });
    expect(runout(8, 14)).toMatchObject({ verdict: "enough" });
  });

  it("rounds the run-out day down, so the owner isn't told a day too late", () => {
    // 3 sold in 14 days with 2 in stock: 9.33 days left, out by December 9
    expect(runout(2, 3)).toMatchObject({ daysLeft: 28 / 3, runsOutOn: "2026-12-09" });
  });

  it("flags an item with none left, whatever it sold", () => {
    for (const stockCount of [0, -2]) {
      expect(runout(stockCount, 0)).toEqual({
        verdict: "restock",
        soldRecently: 0,
        recentDays: 14,
        daysLeft: 0,
        runsOutOn: TODAY,
      });
    }
  });

  it("predicts no run-out for an item that hasn't sold in 14 days", () => {
    expect(runout(12, 0)).toEqual({ verdict: "not_selling", recentDays: 14 });
  });

  it("says more data is needed until an item has 14 days of sales history (R32)", () => {
    expect(runout(10, 28, "2026-11-18")).toEqual({
      verdict: "more_data",
      trackedSince: "2026-11-18",
    });
    expect(runout(10, 0, null)).toEqual({ verdict: "more_data", trackedSince: null });
    // First stocked today: a single day
    expect(runout(10, 2, TODAY)).toMatchObject({ verdict: "more_data" });
  });

  it("uses the owner's own numbers", () => {
    // 2 a day with 10 in stock lasts 5 days, more than 3 restock days
    expect(
      stockRunout({ stockCount: 10, trackedSince: TWO_WEEKS_AGO, soldRecently: 28 }, TODAY, {
        ...RULES,
        reorderDays: 3,
      }),
    ).toMatchObject({ verdict: "enough" });
  });
});
