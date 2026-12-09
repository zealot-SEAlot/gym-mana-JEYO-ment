// The numbers behind the owner's insights (KTD12, R30 to R32, U15), shared so the owner's form and
// the server check them the same way. They are fixed rules, not a trained model: with a few
// hundred members and a few months of records, a rule the owner can read does as well as a model.
import { z } from "zod";

const wholeNumber = (smallest: number, largest: number) =>
  z
    .number("Enter a whole number")
    .int("Enter a whole number")
    .min(smallest, `Enter ${smallest} or more`)
    .max(largest, `Enter at most ${largest}`);

export const insightSettingsSchema = z
  .object({
    // How many recent days the rules look at, for visits and for sales (KTD12: 14)
    recentDays: wholeNumber(7, 60),
    // How many weeks before those days count as a member's usual visits (KTD12: 8)
    usualWeeks: wholeNumber(1, 26),
    // A member is flagged when their recent visits a week fall below this share of their usual
    // ones (KTD12: half, so 50)
    dropPercent: wholeNumber(1, 100),
    // Only members whose membership ends within this many days are checked (KTD12: 30)
    expiresWithinDays: wholeNumber(1, 90),
    // A member needs this many weeks of visits before they are checked (KTD12, R32: 4)
    historyWeeks: wholeNumber(2, 26),
    // A product is flagged to restock when it will last this many days or fewer: the reorder
    // point, its daily sales times how long a restock takes (U15: 7)
    reorderDays: wholeNumber(1, 60),
  })
  // The usual weeks start after the recent days end, so a member's history must reach past them
  .refine((rules) => rules.historyWeeks * 7 > rules.recentDays, {
    path: ["historyWeeks"],
    message: "Use more weeks than the recent days cover",
  });

export type InsightSettings = z.infer<typeof insightSettingsSchema>;

/** The KTD12 numbers, until the owner changes them. */
export const DEFAULT_INSIGHT_SETTINGS: InsightSettings = {
  recentDays: 14,
  usualWeeks: 8,
  dropPercent: 50,
  expiresWithinDays: 30,
  historyWeeks: 4,
  reorderDays: 7,
};
