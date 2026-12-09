// Stored door rejections (R58, KTD10). Every refused scan is kept, so a desk check-in can point at
// the rejection it overrode and the daily report can show its reason (R28).
import { rejections, shortenedScan } from "@jeyos/domain";
import { manilaDate } from "@jeyos/shared";
import type { RejectionReason } from "@jeyos/shared";

import type { GymDatabase } from "../db/client.ts";

/**
 * Saves one refused scan under its door event. Only the first 12 characters of what was scanned
 * are kept, after the plain-text check (shortenedScan), so the table never holds a working code.
 * Call it inside the scan's transaction, so the door event and the rejection are saved together.
 */
export function storeRejection(
  gym: GymDatabase,
  rejection: {
    doorEventId: number;
    reason: RejectionReason;
    scannedValue: string;
    // Who was refused: a member, a day pass (U9), or neither for an invalid code
    memberId: number | null;
    dayPassId: number | null;
  },
  now: Date,
): number {
  return gym
    .insert(rejections)
    .values({
      doorEventId: rejection.doorEventId,
      occurredAt: now.toISOString(),
      manilaDate: manilaDate(now),
      reason: rejection.reason,
      scannedValue: shortenedScan(rejection.scannedValue),
      memberId: rejection.memberId,
      dayPassId: rejection.dayPassId,
    })
    .returning({ id: rejections.id })
    .get().id;
}
