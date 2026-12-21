// The membership ledger: what the expiry replay reads (KTD8, R47). U4 adds the owner's carried-over
// dates (R44); U7 adds renewals, their void, and their back-entry (KTD19). Nothing here stores an
// expiry date: expiryOf works it out each time.
import {
  carriedOverExpiries,
  EMPTY_LEDGER,
  expiryDate,
  ledgersOf,
  members,
  plans,
  renewals,
} from "@jeyos/domain";
import type { Payment } from "@jeyos/shared";
import Database from "better-sqlite3";
import { and, eq } from "drizzle-orm";

import { writeAudit } from "../audit/audit-log.ts";
import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { enteredNow } from "../db/record-columns.ts";
import { HttpError } from "../http/errors.ts";
import { auditAfterOutageEntry, entryColumns } from "../payments/entry-context.ts";
import type { EntryContext } from "../payments/entry-context.ts";
import { recordPayment, voidPayment } from "../payments/payments.service.ts";

/**
 * Renews a member on a plan and returns the new renewal's id, its payment's id (for the receipt
 * photo, U23), and the member's new expiry (R11).
 * The payment and the renewal save in one transaction, or neither does (KTD19). The amount is the
 * plan's price now, and the renewal copies the plan's length, unit, and price, so a later change
 * to the plan leaves this renewal as it was (R7). A normal context renews now; an after-outage one
 * is U13's back-entry, dated by the paper log's time and checked against the R48 window.
 * Throws HttpError: 404 member_not_found or plan_not_found, 409 plan_retired (R60), 409
 * reference_on_file, or an EntryRefusedError from the window. A plan always costs more than ₱0
 * (priceSchema), so every renewal has its payment.
 */
export function renewMember(
  gym: GymDatabase,
  context: EntryContext,
  renewal: { memberId: number; planId: number } & Payment,
): { renewalId: number; paymentId: number; expiresOn: string | null } {
  return gym.transaction(() => {
    const member = gym
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.id, renewal.memberId), eq(members.erased, false)))
      .get();
    if (member === undefined) {
      throw new HttpError(404, "member_not_found");
    }
    const plan = gym.select().from(plans).where(eq(plans.id, renewal.planId)).get();
    if (plan === undefined) {
      throw new HttpError(404, "plan_not_found");
    }
    if (plan.retired) {
      throw new HttpError(409, "plan_retired");
    }
    const paymentId = recordPayment(gym, context, {
      kind: "membership",
      amountCentavos: plan.priceCentavos,
      method: renewal.method,
      referenceNumber: renewal.referenceNumber,
    });
    const copied = {
      memberId: member.id,
      planId: plan.id,
      planLength: plan.length,
      planLengthUnit: plan.lengthUnit,
      planPriceCentavos: plan.priceCentavos,
      paymentId,
    };
    const { id } = gym
      .insert(renewals)
      .values({ ...entryColumns(context), ...copied })
      .returning({ id: renewals.id })
      .get();
    // recordPayment wrote one for the payment; the renewal is its own record (KTD9)
    auditAfterOutageEntry(gym, context, { tableName: "renewals", rowId: id, after: copied });
    return { renewalId: id, paymentId, expiresOn: expiryOf(gym, member.id) };
  });
}

/**
 * Voids a renewal and its payment together, with an audit row for each naming who and why (KTD9,
 * R41). The replay then leaves it out, so later renewals and the expiry move on their own (R47,
 * AE11). A renewal already voided is left alone, which makes a repeated void harmless. Only the
 * owner may void; U12's route checks that. Runs in its own transaction, or inside the caller's.
 */
export function voidRenewal(
  gym: GymDatabase,
  renewalId: number,
  by: Pick<SignedIn, "accountId" | "displayName">,
  reason: string,
): "voided" | "already_voided" | "renewal_not_found" {
  return gym.transaction(() => {
    const renewal = gym
      .select({ paymentId: renewals.paymentId, manilaDate: renewals.manilaDate })
      .from(renewals)
      .where(eq(renewals.id, renewalId))
      .get();
    if (renewal === undefined) {
      return "renewal_not_found";
    }
    // Changes the row only if it isn't voided yet, so two voids at once void it once
    const { changes } = gym
      .update(renewals)
      .set({ voided: true })
      .where(and(eq(renewals.id, renewalId), eq(renewals.voided, false)))
      .run();
    if (changes === 0) {
      return "already_voided";
    }
    writeAudit(gym, {
      tableName: "renewals",
      rowId: renewalId,
      action: "void",
      account: { id: by.accountId, displayName: by.displayName },
      recordManilaDate: renewal.manilaDate,
      reason,
      before: { voided: false },
      after: { voided: true },
    });
    voidPayment(gym, renewal.paymentId, by, reason);
    return "voided";
  });
}

/**
 * Records an existing member's expiry date copied from the logbook or wall list (R44), marked as
 * carried over and with an audit row naming who entered it (KTD9). No payment is made, so the
 * daily report never counts it as income. Only the owner may call this; the route checks that.
 */
export function carryOverExpiry(
  gym: GymDatabase,
  memberId: number,
  expiresOn: string,
  by: Pick<SignedIn, "accountId" | "displayName">,
  now: Date,
): "saved" | "member_not_found" | "already_carried_over" {
  const member = gym
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.id, memberId), eq(members.erased, false)))
    .get();
  if (member === undefined) {
    return "member_not_found";
  }
  const entered = enteredNow(by, now);
  try {
    gym.transaction(() => {
      const { id } = gym
        .insert(carriedOverExpiries)
        .values({ ...entered, memberId, expiresOn })
        .returning({ id: carriedOverExpiries.id })
        .get();
      // Same connection, inside the same transaction: if this fails, the entry goes too (KTD9)
      writeAudit(gym, {
        tableName: "carried_over_expiries",
        rowId: id,
        action: "carry_over",
        account: { id: by.accountId, displayName: by.displayName },
        recordManilaDate: entered.manilaDate,
        after: { memberId, expiresOn },
      });
    });
  } catch (error) {
    // carried_over_expiries_one_per_member: the member already has one that isn't voided (KTD8).
    // A wrong one is voided first (U12), then entered again. The database decides, so two
    // entries sent at once can't both pass a check made before saving
    if (error instanceof Database.SqliteError && error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return "already_carried_over";
    }
    throw error;
  }
  return "saved";
}

/**
 * Voids a carried-over date copied wrongly from the logbook, with an audit row naming who and why
 * (KTD9, R41). The replay then leaves it out (KTD8), and the owner can enter the right date, since
 * only a non-voided entry counts toward one per member. An entry already voided is left alone.
 * Only the owner may void; U12's route checks that.
 */
export function voidCarriedOverExpiry(
  gym: GymDatabase,
  entryId: number,
  by: Pick<SignedIn, "accountId" | "displayName">,
  reason: string,
): "voided" | "already_voided" | "carried_over_expiry_not_found" {
  return gym.transaction(() => {
    const entry = gym
      .select({ manilaDate: carriedOverExpiries.manilaDate })
      .from(carriedOverExpiries)
      .where(eq(carriedOverExpiries.id, entryId))
      .get();
    if (entry === undefined) {
      return "carried_over_expiry_not_found";
    }
    // Changes the row only if it isn't voided yet, so two voids at once void it once
    const { changes } = gym
      .update(carriedOverExpiries)
      .set({ voided: true })
      .where(and(eq(carriedOverExpiries.id, entryId), eq(carriedOverExpiries.voided, false)))
      .run();
    if (changes === 0) {
      return "already_voided";
    }
    writeAudit(gym, {
      tableName: "carried_over_expiries",
      rowId: entryId,
      action: "void",
      account: { id: by.accountId, displayName: by.displayName },
      recordManilaDate: entry.manilaDate,
      reason,
      before: { voided: false },
      after: { voided: true },
    });
    return "voided";
  });
}

/** The member's last active day as a Manila date, or null when they have never been active. */
export function expiryOf(gym: GymDatabase, memberId: number): string | null {
  return expiryDate(ledgersOf(gym, { memberIds: [memberId] }).get(memberId) ?? EMPTY_LEDGER);
}
