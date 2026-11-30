// The before and after snapshots of an update (KTD17, U20 step 3): every member's expiry date and
// the last 90 days of daily report totals, as one flat list of named values. The release that is
// running records the before snapshot, and the new release records the after snapshot, so a
// change in either the tables or the code that reads them shows up as a difference.
// Both releases read and write this shape, so keep the names stable from one release to the next.
import { dailyReport, expiryDate, ledgersOf } from "@jeyos/domain";

import type { GymDatabase } from "../db/client.ts";
import { closingTime } from "../reports/reports.service.ts";
import { readSetting } from "../settings/settings.ts";

/** Named values such as "expiry.12": "2026-12-01" or "report.2026-11-24.takings.cashCentavos": 18000. */
export type Snapshot = Record<string, string | number | null>;

export interface Difference {
  key: string;
  before: string | number | null;
  after: string | number | null;
}

/** A change a release makes on purpose, listed in this-release.ts. */
export interface IntendedChange extends Difference {
  why: string;
}

const REPORT_DAYS = 90;

/** The Manila date `days` days before `manilaDate`. Manila has no daylight saving, so a day is always 24 hours */
function daysBefore(manilaDate: string, days: number): string {
  const day = new Date(`${manilaDate}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
}

/**
 * The snapshot as of manilaDate, the day the pre-update copy was taken. The after snapshot uses
 * the same day, so an update that runs past midnight still compares the same 90 days.
 */
export function snapshot(gym: GymDatabase, manilaDate: string): Snapshot {
  const values: Snapshot = {};
  // Every member who isn't erased; null for one who was never active
  for (const [memberId, ledger] of ledgersOf(gym)) {
    values[`expiry.${memberId}`] = expiryDate(ledger);
  }
  const closing = readSetting(gym, closingTime);
  for (let back = 0; back < REPORT_DAYS; back += 1) {
    const day = daysBefore(manilaDate, back);
    const report = dailyReport(gym, day, closing);
    // The totals, not the lists: each list's rows already count toward these
    for (const [section, totals] of Object.entries({
      takings: report.takings,
      income: report.income,
      checkInCounts: report.checkInCounts,
    })) {
      for (const [name, value] of Object.entries(totals)) {
        values[`report.${day}.${section}.${name}`] = value;
      }
    }
  }
  return values;
}

/**
 * Every value that changed between the snapshots and isn't on the intended-changes list with the
 * same before and after. A value missing from the after snapshot, like a member who disappeared,
 * counts as changed to null. A value only the after snapshot has, like a total a new release adds
 * to the report, has nothing to compare with and is left out.
 */
export function unexpectedDifferences(
  before: Snapshot,
  after: Snapshot,
  intended: readonly IntendedChange[],
): Difference[] {
  return Object.keys(before)
    .map((key) => ({ key, before: before[key] ?? null, after: after[key] ?? null }))
    .filter((difference) => difference.before !== difference.after)
    .filter(
      (difference) =>
        !intended.some(
          (change) =>
            change.key === difference.key &&
            change.before === difference.before &&
            change.after === difference.after,
        ),
    );
}
