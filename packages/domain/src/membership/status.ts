// A member's status color for a Manila day (R10, U7 plan step 4). The day is passed in, never
// read from the clock, so the daily report (U11) can show what an earlier day showed.
import { addPlanLength, EXPIRING_SOON_DAYS } from "@jeyos/shared";
import type { MembershipStatus } from "@jeyos/shared";

import { isActiveOn } from "./expiry.ts";

/**
 * Active, expiring soon (7 days or fewer left, R10), or expired. A member who has never been
 * active has no expiry and shows as expired, since the door rejects them the same way (R17).
 */
export function statusOn(expiresOn: string | null, manilaDay: string): MembershipStatus {
  if (expiresOn === null || !isActiveOn(expiresOn, manilaDay)) {
    return "expired";
  }
  // On September 15, the last expiring-soon day is September 22
  return expiresOn <= addPlanLength(manilaDay, EXPIRING_SOON_DAYS, "day")
    ? "expiring_soon"
    : "active";
}
