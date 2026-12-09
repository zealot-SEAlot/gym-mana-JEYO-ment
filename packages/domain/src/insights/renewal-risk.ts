// Which members may not renew, from a drop in how often they visit (R30, R32, KTD12, U15). A rule
// the owner can read, not a trained model: a member is at risk when their visits a week over the
// recent days fall below a share (half) of their usual visits a week over the weeks before, and
// their membership ends soon. Pure: no database, so the online service can run it too (KTD16).
// The history it reads comes from history.ts.
import { addDays, daysBetween } from "@jeyos/shared";
import type { InsightSettings } from "@jeyos/shared";

import { statusOn } from "../membership/status.ts";

/** One member's visits, as history.ts reads them. */
export interface VisitHistory {
  // The last active day from the expiry replay (KTD8), or null when never active
  expiresOn: string | null;
  // The Manila day of their first visit that wasn't voided, or null when they never visited
  firstVisitOn: string | null;
  // The Manila days they visited, voided visits left out. A day counts once however many times
  // they came in, since the door lets a member in once a day (R15). Days outside the recent and
  // usual weeks are ignored
  visitDays: readonly string[];
}

/** What the rule found, with the numbers behind it, so the screen can say why (R30). */
export type RenewalRisk =
  // Fewer weeks of visits than the owner's minimum, so there is nothing to compare yet (R32)
  | {
      verdict: "more_data";
      expiresOn: string;
      daysLeft: number;
      firstVisitOn: string | null;
    }
  | {
      verdict: "at_risk" | "steady";
      expiresOn: string;
      daysLeft: number;
      // Visits in the recent days, today included
      recentVisits: number;
      recentDays: number;
      // Visits in the usual weeks just before, and how many days those weeks cover. Fewer than
      // the owner's usual weeks when the member's first visit is more recent
      usualVisits: number;
      usualDays: number;
    };

/**
 * The rule for one member on a Manila day, or null when it doesn't apply: they have already
 * expired, were never active, or their membership ends later than the owner's window.
 */
export function renewalRisk(
  history: VisitHistory,
  today: string,
  rules: InsightSettings,
): RenewalRisk | null {
  const { expiresOn, firstVisitOn } = history;
  if (expiresOn === null || statusOn(expiresOn, today) === "expired") {
    return null;
  }
  const daysLeft = daysBetween(today, expiresOn);
  if (daysLeft > rules.expiresWithinDays) {
    return null;
  }
  // The first visit's day counts, so a member who first came 28 days ago today has 4 weeks
  const historyDays = firstVisitOn === null ? 0 : daysBetween(firstVisitOn, today) + 1;
  if (firstVisitOn === null || historyDays < rules.historyWeeks * 7) {
    return { verdict: "more_data", expiresOn, daysLeft, firstVisitOn };
  }

  // The recent days end today. The usual weeks end the day before them and start no earlier than
  // the first visit, so a newer member isn't compared with weeks before they joined
  const recentFrom = addDays(today, -(rules.recentDays - 1));
  const usualWeeksFrom = addDays(recentFrom, -rules.usualWeeks * 7);
  const usualFrom = firstVisitOn > usualWeeksFrom ? firstVisitOn : usualWeeksFrom;
  const days = new Set(history.visitDays);
  const visitsIn = (from: string, until: string) =>
    [...days].filter((day) => day >= from && day <= until).length;
  const recentVisits = visitsIn(recentFrom, today);
  const usualVisits = visitsIn(usualFrom, addDays(recentFrom, -1));
  const usualDays = daysBetween(usualFrom, recentFrom);

  // recent visits a week < share × usual visits a week, with both sides multiplied out so no
  // rounding decides a tie: exactly half is not below half
  const atRisk =
    recentVisits * usualDays * 100 < usualVisits * rules.recentDays * rules.dropPercent;
  return {
    verdict: atRisk ? "at_risk" : "steady",
    expiresOn,
    daysLeft,
    recentVisits,
    recentDays: rules.recentDays,
    usualVisits,
    usualDays,
  };
}
