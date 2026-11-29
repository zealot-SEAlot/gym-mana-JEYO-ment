// A member's expiry date, worked out from their ledger every time, never stored (KTD8, R47).
// The starting point is the owner's carried-over date (R44, U4c); the renewals are replayed on
// top of it in the order they happened (R11, R55, U7). Pure: no database, so the online service
// can run it too (KTD16). The ledger query is in ledgers.ts.
import { addPlanLength } from "@jeyos/shared";
import type { PlanLengthUnit } from "@jeyos/shared";

/** One non-voided renewal, with the plan length copied when it was paid (R7). */
export interface LedgerRenewal {
  // The row id: two renewals at the same moment replay in row order (KTD8)
  id: number;
  // When it was paid, as UTC text. For an after-outage entry, the time on the paper log (R48)
  occurredAt: string;
  // The Manila day it was paid: on or before the expiry is on time (R11)
  manilaDate: string;
  planLength: number;
  planLengthUnit: PlanLengthUnit;
}

/** The member's non-voided ledger entries (KTD8). */
export interface Ledger {
  // The one non-voided carried-over date, like "2026-10-30", or null when there is none (KTD8)
  carriedOverExpiresOn: string | null;
  // In any order: expiryDate sorts them
  renewals: readonly LedgerRenewal[];
}

/** A ledger with nothing in it: a member who has never been active. */
export const EMPTY_LEDGER: Ledger = { carriedOverExpiresOn: null, renewals: [] };

// A run of on-time monthly renewals (KTD7): the day it started and the months added since. Its
// expiry is always start + months, counted from the start, so a January 31 run gives February 28,
// then March 31. Counting from February 28 instead would give March 28 and lose days (R55)
interface Run {
  start: string;
  months: number;
}

function endOf(run: Run): string {
  return run.months === 0 ? run.start : addPlanLength(run.start, run.months, "month");
}

// Original time first, then row id, so the same records always replay the same way (KTD8)
function byOriginalTime(a: LedgerRenewal, b: LedgerRenewal): number {
  // UTC text in one format sorts like the times it holds
  if (a.occurredAt !== b.occurredAt) {
    return a.occurredAt < b.occurredAt ? -1 : 1;
  }
  return a.id - b.id;
}

/** The member's last active day as a Manila date, or null for a member who has never been active. */
export function expiryDate(ledger: Ledger): string | null {
  // A carried-over date starts a run (KTD7)
  let run: Run | null =
    ledger.carriedOverExpiresOn === null ? null : { start: ledger.carriedOverExpiresOn, months: 0 };
  for (const renewal of [...ledger.renewals].sort(byOriginalTime)) {
    // R11: paid on or before the expiry day extends from it; paid later starts on the payment day.
    // A member with no expiry yet starts on the payment day too
    const current = run !== null && renewal.manilaDate <= endOf(run) ? run : null;
    if (renewal.planLengthUnit === "day") {
      // A plan in days starts a new run that ends where the days end (KTD7)
      const from = current === null ? renewal.manilaDate : endOf(current);
      run = { start: addPlanLength(from, renewal.planLength, "day"), months: 0 };
    } else if (current !== null) {
      // Months go on the same run, still counted from its start
      run = { start: current.start, months: current.months + renewal.planLength };
    } else {
      // A late renewal (or a member's first) starts a new run on the payment day
      run = { start: renewal.manilaDate, months: renewal.planLength };
    }
  }
  return run === null ? null : endOf(run);
}

/**
 * Whether the member may use the gym on a Manila day. The expiry date is the last active day
 * (R55), so a member who expires on October 30 is active all of October 30 and expired on
 * October 31. Both dates are YYYY-MM-DD, so comparing the text compares the days.
 */
export function isActiveOn(expiresOn: string | null, manilaDay: string): boolean {
  return expiresOn !== null && manilaDay <= expiresOn;
}
