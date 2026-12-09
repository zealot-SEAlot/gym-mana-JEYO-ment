// Reads members' ledgers from the gym database for the expiry replay (KTD8, KTD16, U7). Read-only,
// so the server, the daily report (U11), and the publish job (U17) all get the same answer.
import { and, eq, inArray, lte } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { AnySQLiteColumn, BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";

import { carriedOverExpiries, renewals } from "../schema/memberships.ts";
import { members } from "../schema/members.ts";
import { payments } from "../schema/payments.ts";
import type { Ledger, LedgerRenewal } from "./expiry.ts";

/** Any Drizzle connection to the gym database. The server's GymDatabase is one. */
export type GymReader = BaseSQLiteDatabase<"sync", unknown>;

/**
 * Every member's non-voided ledger, keyed by member id, for members who aren't erased.
 * asOf, a Manila date, keeps only what had happened by the end of that day: the members
 * registered by then and the entries dated on or before it. The expiring-soon list for an earlier
 * day then matches what that day showed, not today's (U11). Leave it out for everything.
 * memberIds limits it to those members.
 */
export function ledgersOf(
  gym: GymReader,
  { asOf, memberIds }: { asOf?: string; memberIds?: readonly number[] } = {},
): Map<number, Ledger> {
  const upTo = (manilaDate: AnySQLiteColumn): SQL | undefined =>
    asOf === undefined ? undefined : lte(manilaDate, asOf);
  const only = (memberId: AnySQLiteColumn): SQL | undefined =>
    memberIds === undefined ? undefined : inArray(memberId, [...memberIds]);

  const found = gym
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.erased, false), upTo(members.manilaDate), only(members.id)))
    .all();
  const carriedOver = new Map<number, string>();
  const paid = new Map<number, LedgerRenewal[]>(found.map(({ id }) => [id, []]));

  // At most one non-voided entry per member (carried_over_expiries_one_per_member)
  const entries = gym
    .select({ memberId: carriedOverExpiries.memberId, expiresOn: carriedOverExpiries.expiresOn })
    .from(carriedOverExpiries)
    .where(
      and(
        eq(carriedOverExpiries.voided, false),
        upTo(carriedOverExpiries.manilaDate),
        only(carriedOverExpiries.memberId),
      ),
    )
    .all();
  for (const { memberId, expiresOn } of entries) {
    carriedOver.set(memberId, expiresOn);
  }

  // A renewal counts only while both it and its payment stand: voiding either one takes it out
  // of the replay, so later expiries move on their own (R47, AE11)
  const rows = gym
    .select({
      memberId: renewals.memberId,
      id: renewals.id,
      occurredAt: renewals.occurredAt,
      manilaDate: renewals.manilaDate,
      planLength: renewals.planLength,
      planLengthUnit: renewals.planLengthUnit,
    })
    .from(renewals)
    .innerJoin(payments, eq(payments.id, renewals.paymentId))
    .where(
      and(
        eq(renewals.voided, false),
        eq(payments.voided, false),
        upTo(renewals.manilaDate),
        only(renewals.memberId),
      ),
    )
    .all();
  for (const { memberId, ...renewal } of rows) {
    // An erased member's entries have no ledger to go in
    paid.get(memberId)?.push(renewal);
  }

  return new Map(
    [...paid].map(([id, memberRenewals]) => [
      id,
      { carriedOverExpiresOn: carriedOver.get(id) ?? null, renewals: memberRenewals },
    ]),
  );
}
