// The power-cut part of the daily report (R46, R48, U13 plan steps 3 and 4), for U11 to put
// together with the other sections. Worked out from the records each time, like every section, so
// a void clears a flag on its own (R61). No names, like membershipSection: U11 adds them by id.
import { and, asc, eq, gt, lt } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import type { GymReader } from "../membership/ledgers.ts";
import { auditLog } from "../schema/audit.ts";
import { renewals } from "../schema/memberships.ts";
import { payments } from "../schema/payments.ts";

/**
 * One Manila day's paper records that were refused, and its back-entered renewals that may have
 * been paid twice.
 * - refused: every paper record the system refused for this day, with who tried, when, why (the
 *   error code, like entry_needs_owner), and what was on paper. Nothing on paper is lost silently.
 * - possibleDoublePayments: an after-outage renewal for a member who had already paid again in
 *   the system, for a later time, before the paper one was typed in. Both stand, so the owner
 *   checks whether the member really paid twice and voids one if not (U12).
 */
export function outageSection(gym: GymReader, manilaDate: string) {
  const refused = gym
    .select({
      tableName: auditLog.tableName,
      triedByName: auditLog.accountName,
      triedAt: auditLog.actedAt,
      reason: auditLog.reason,
      afterJson: auditLog.afterJson,
    })
    .from(auditLog)
    .where(
      and(eq(auditLog.action, "back_entry_refused"), eq(auditLog.recordManilaDate, manilaDate)),
    )
    .orderBy(asc(auditLog.id))
    .all()
    .map(({ afterJson, ...row }) => ({
      ...row,
      // back-entry.service.ts always stores what was on paper
      paper: JSON.parse(afterJson ?? "{}") as Record<string, unknown>,
    }));

  // A renewal counts only while both it and its payment stand, as in the expiry replay (KTD8)
  const later = alias(renewals, "later");
  const laterPayment = alias(payments, "later_payment");
  const possibleDoublePayments = gym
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

  return { refused, possibleDoublePayments };
}
