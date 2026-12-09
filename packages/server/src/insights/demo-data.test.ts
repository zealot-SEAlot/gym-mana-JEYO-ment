// The demo database (R33): its sample history gives every kind of insight the owner can see, so
// presenting it shows flagged members and products with the reasons behind each flag.
import { DEFAULT_INSIGHT_SETTINGS } from "@jeyos/shared";
import { describe, expect, it } from "vitest";

import { demoDatabase } from "./demo-data.ts";
import { ownerInsights } from "./insights.service.ts";

// 10:00 AM on November 30 in Manila
const NOW = new Date("2026-11-30T02:00:00.000Z");

describe("demoDatabase", () => {
  const demo = demoDatabase(NOW);
  const insights = ownerInsights(demo, DEFAULT_INSIGHT_SETTINGS, "2026-11-30");

  it("flags the members whose visits dropped, and only checks those ending within 30 days", () => {
    expect(insights.members.map(({ name, verdict }) => [name, verdict])).toEqual([
      ["Fred Lim", "at_risk"],
      ["Ben Dizon", "at_risk"],
      ["Ana Santos", "steady"],
      ["Ella Mendoza", "more_data"],
      ["Carla Reyes", "at_risk"],
      ["Dan Cruz", "steady"],
    ]);
    expect(insights.members[1]).toMatchObject({
      expiresOn: "2026-12-09",
      daysLeft: 9,
      recentVisits: 1,
      // Ben's first visit was 68 days ago, so his usual weeks start there, a day short of 8
      usualVisits: 24,
      usualDays: 55,
    });
  });

  it("flags the shelf item about to run out", () => {
    expect(insights.products).toEqual([
      expect.objectContaining({ name: "Bottled water", verdict: "enough", stockCount: 63 }),
      // Sold 2 a day on the 13 days before today
      expect.objectContaining({
        name: "Energy drink",
        verdict: "restock",
        stockCount: 10,
        soldRecently: 26,
        runsOutOn: "2026-12-05",
      }),
      expect.objectContaining({ name: "Pre-workout sachet", verdict: "more_data" }),
      expect.objectContaining({ name: "Protein bar", verdict: "not_selling", stockCount: 16 }),
    ]);
  });

  it("keeps its records in memory, apart from any file", () => {
    expect(demo.gym.$client.memory).toBe(true);
  });
});
