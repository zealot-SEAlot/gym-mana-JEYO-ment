import { describe, expect, it } from "vitest";

import { DEFAULT_INSIGHT_SETTINGS, insightSettingsSchema } from "./insights.ts";

describe("insightSettingsSchema", () => {
  it("takes the KTD12 numbers", () => {
    expect(insightSettingsSchema.parse(DEFAULT_INSIGHT_SETTINGS)).toEqual(DEFAULT_INSIGHT_SETTINGS);
  });

  it("refuses part of a number and a share over 100", () => {
    const result = insightSettingsSchema.safeParse({
      ...DEFAULT_INSIGHT_SETTINGS,
      recentDays: 14.5,
      dropPercent: 101,
    });
    expect(result.error?.flatten().fieldErrors).toEqual({
      recentDays: ["Enter a whole number"],
      dropPercent: ["Enter at most 100"],
    });
  });

  it("refuses a history no longer than the recent days, which would leave no usual weeks", () => {
    const result = insightSettingsSchema.safeParse({
      ...DEFAULT_INSIGHT_SETTINGS,
      recentDays: 28,
      historyWeeks: 4,
    });
    expect(result.error?.flatten().fieldErrors).toEqual({
      historyWeeks: ["Use more weeks than the recent days cover"],
    });
  });
});
