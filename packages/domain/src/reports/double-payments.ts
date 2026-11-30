// The power-cut flag of the daily report (U13 plan step 4), for U11 to add to the report. Worked
// out from the records each time, like every section, so a void clears the flag on its own (R61).
// No names, like membershipSection: U11 adds them by member id. Refused paper records need nothing
// here: U11's report lists the back_entry_refused audit rows back-entry.service.ts writes.
import { and, asc, eq, gt, lt } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import type { GymReader } from "../membership/ledgers.ts";
import { renewals } from "../schema/memberships.ts";
import { payments } from "../schema/payments.ts";

/**
 * One Manila day's back-entered renewals that may have been paid twice: an after-outage renewal
 * for a member who had already paid again in the system, for a later time, before the paper one
 * was typed in. Both stand, so the owner checks whether the member really paid twice and voids
 * one if not (U12). A renewal counts only while both it and its payment stand, as in the expiry
 * replay (KTD8).
 */
export function possibleDoublePayments(gym: GymReader, manilaDate: string) {
  const later = alias(renewals, "later");
  const laterPayment = alias(payments, "later_payment");
  return gym
    .select({
      renewalId: renewals.id,
      memberId: renewals.memberId,
      occurredAt: renewals.occurredAt,
      laterRenewalId: later.id,
      laterOccurredAt: later.occurredAt,
    })
    .from(renewals)
    .innerJoin(payments, eq(payments.id, renewals.paymentId))
    .innerJoin(
      later,
      and(
        eq(later.memberId, renewals.memberId),
        // Paid for a later time, but typed in before the paper renewal was
        gt(later.occurredAt, renewals.occurredAt),
        lt(later.enteredAt, renewals.enteredAt),
        eq(later.voided, false),
      ),
    )
    .innerJoin(
      laterPayment,
      and(eq(laterPayment.id, later.paymentId), eq(laterPayment.voided, false)),
    )
    .where(
      and(
        eq(renewals.manilaDate, manilaDate),
        eq(renewals.entryMode, "after_outage"),
        eq(renewals.voided, false),
        eq(payments.voided, false),
      ),
    )
    .orderBy(asc(renewals.occurredAt), asc(renewals.id), asc(later.id))
    .all();
}
