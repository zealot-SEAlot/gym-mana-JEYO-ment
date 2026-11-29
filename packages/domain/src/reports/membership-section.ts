// The membership part of the daily report (R28, U7 plan step 5), for U11 to put together with the
// other sections. Worked out from the records each time, never from stored totals, so a void or a
// back-entry changes the day's numbers on its own (R61). No names: they may live in the local-only
// file (KTD13), so U11 adds them by member id.
import { and, asc, eq } from "drizzle-orm";

import { expiryDate } from "../membership/expiry.ts";
import { ledgersOf } from "../membership/ledgers.ts";
import type { GymReader } from "../membership/ledgers.ts";
import { statusOn } from "../membership/status.ts";
import { renewals } from "../schema/memberships.ts";
import { payments } from "../schema/payments.ts";
import { plans } from "../schema/plans.ts";

/**
 * One Manila day's renewals and membership income, and the members who were expiring soon that
 * day (R12). Voided renewals and voided payments are left out. Carried-over dates are never
 * income (R44), so they don't appear here.
 */
export function membershipSection(gym: GymReader, manilaDate: string) {
  const renewed = gym
    .select({
      renewalId: renewals.id,
      memberId: renewals.memberId,
      // The plan's name now; the length and price are the copies the renewal made (R7)
      planName: plans.name,
      planLength: renewals.planLength,
      planLengthUnit: renewals.planLengthUnit,
      amountCentavos: payments.amountCentavos,
      method: payments.method,
      referenceNumber: payments.referenceNumber,
      occurredAt: renewals.occurredAt,
      entryMode: renewals.entryMode,
      enteredByName: renewals.enteredByName,
    })
    .from(renewals)
    .innerJoin(payments, eq(payments.id, renewals.paymentId))
    .innerJoin(plans, eq(plans.id, renewals.planId))
    .where(
      and(
        eq(renewals.manilaDate, manilaDate),
        eq(renewals.voided, false),
        eq(payments.voided, false),
      ),
    )
    .orderBy(asc(renewals.occurredAt), asc(renewals.id))
    .all();

  const expiringSoon = [...ledgersOf(gym, { asOf: manilaDate })]
    .map(([memberId, ledger]) => ({ memberId, expiresOn: expiryDate(ledger) }))
    .filter(({ expiresOn }) => statusOn(expiresOn, manilaDate) === "expiring_soon")
    .sort(
      (a, b) => (a.expiresOn ?? "").localeCompare(b.expiresOn ?? "") || a.memberId - b.memberId,
    );

  return {
    renewals: renewed,
    incomeCentavos: renewed.reduce((total, renewal) => total + renewal.amountCentavos, 0),
    expiringSoon,
  };
}
