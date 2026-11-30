// One payment service for every peso the gym takes: memberships, day passes, and sales (R27,
// KTD19). Built in U6. It never runs on its own: renewals (U7), day passes (U9), and sales (U10)
// call recordPayment inside their own transaction, so a payment is saved together with what it
// paid for, or not at all. The owners of what was paid for call voidPayment the same way, and
// the owner's corrections screen (U12) calls correctPayment to fix a wrong method or reference.
import { payments } from "@jeyos/domain";
import type { PAYMENT_KINDS } from "@jeyos/domain";
import type { Payment } from "@jeyos/shared";
import Database from "better-sqlite3";
import { and, eq } from "drizzle-orm";

import { writeAudit } from "../audit/audit-log.ts";
import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { auditAfterOutageEntry, entryColumns } from "./entry-context.ts";
import type { EntryContext } from "./entry-context.ts";

/** A payment to record: what it was for, how much, and how it was paid (paymentSchema). */
export interface NewPayment extends Payment {
  kind: (typeof PAYMENT_KINDS)[number];
  // Whole centavos (KTD7), worked out by the server from the plan, the day-pass price, or the
  // sale's lines with pesosToCentavos, never typed in by staff
  amountCentavos: number;
}

/**
 * Saves one payment and returns its id, for the renewal, day pass, or sale row to point at.
 * Call it inside the caller's transaction, passing the database itself (writeAudit reads its
 * connection). Every refusal throws, so whatever the caller saved before it is rolled back too:
 * - EntryRefusedError when the R48 window refuses the context (entry-context.ts)
 * - HttpError 409 "reference_on_file" when a non-voided payment already has this reference
 * - a plain Error for an amount that isn't a positive whole number of centavos, which is a bug in
 *   the caller, since staff never type the amount
 */
export function recordPayment(
  gym: GymDatabase,
  context: EntryContext,
  payment: NewPayment,
): number {
  if (!gym.$client.inTransaction) {
    throw new Error("recordPayment must run inside the transaction of what the payment is for");
  }
  // The database refuses zero and below too (payments_amount). This also stops a fraction of a
  // centavo, which SQLite would quietly store as a decimal
  if (!Number.isSafeInteger(payment.amountCentavos) || payment.amountCentavos <= 0) {
    throw new Error(
      `A payment needs a positive whole number of centavos, got ${payment.amountCentavos}`,
    );
  }
  const values = {
    kind: payment.kind,
    amountCentavos: payment.amountCentavos,
    method: payment.method,
    referenceNumber: payment.referenceNumber,
  };
  let id: number;
  try {
    ({ id } = gym
      .insert(payments)
      .values({ ...entryColumns(context), ...values })
      .returning({ id: payments.id })
      .get());
  } catch (error) {
    // payments_reference_number: a non-voided payment has the same reference, ignoring every
    // space and upper and lower case (block 4). The database decides, so two desks sending the
    // same transfer at once can't both pass a check made before saving. A failed statement leaves
    // the caller's transaction open, and this throw rolls it back
    if (error instanceof Database.SqliteError && error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      throw new HttpError(409, "reference_on_file");
    }
    throw error;
  }
  auditAfterOutageEntry(gym, context, { tableName: "payments", rowId: id, after: values });
  return id;
}

/**
 * Voids a payment, with an audit row naming who and why (KTD9, R41). The owning service calls it
 * inside its transaction when it voids what was paid for, so a sale and its payment always move
 * together (U12). A payment already voided is left alone, which makes a repeated void harmless.
 * A voided payment's reference number may be entered again (block 4). Only the owner may void;
 * the route that calls this checks that.
 */
export function voidPayment(
  gym: GymDatabase,
  paymentId: number,
  by: Pick<SignedIn, "accountId" | "displayName">,
  reason: string,
): "voided" | "already_voided" | "payment_not_found" {
  // Checked first: outside a transaction the void would be saved before writeAudit refused
  if (!gym.$client.inTransaction) {
    throw new Error("voidPayment must run inside the transaction of what the payment was for");
  }
  const payment = gym
    .select({ manilaDate: payments.manilaDate })
    .from(payments)
    .where(eq(payments.id, paymentId))
    .get();
  if (payment === undefined) {
    return "payment_not_found";
  }
  // Changes the row only if it isn't voided yet, so two voids at once void it once
  const { changes } = gym
    .update(payments)
    .set({ voided: true })
    .where(and(eq(payments.id, paymentId), eq(payments.voided, false)))
    .run();
  if (changes === 0) {
    return "already_voided";
  }
  writeAudit(gym, {
    tableName: "payments",
    rowId: paymentId,
    action: "void",
    account: { id: by.accountId, displayName: by.displayName },
    recordManilaDate: payment.manilaDate,
    reason,
    before: { voided: false },
    after: { voided: true },
  });
  return "voided";
}

/**
 * Corrects how a payment was made, such as cash typed in for a GCash transfer (R41, U12 step 4),
 * with a `correct` audit row holding the method and reference before and after, and the reason
 * (KTD9). The amount never changes. The new reference goes through the same duplicate check as a
 * new payment (payments_reference_number), so a reference already on file is refused with
 * HttpError 409 "reference_on_file". A voided payment can't be corrected, and a correction that
 * changes nothing saves nothing. Only the owner may correct; U12's route checks that.
 */
export function correctPayment(
  gym: GymDatabase,
  paymentId: number,
  by: Pick<SignedIn, "accountId" | "displayName">,
  correction: Payment,
  reason: string,
): "corrected" | "unchanged" | "already_voided" | "payment_not_found" {
  return gym.transaction(() => {
    const payment = gym
      .select({
        method: payments.method,
        referenceNumber: payments.referenceNumber,
        manilaDate: payments.manilaDate,
        voided: payments.voided,
      })
      .from(payments)
      .where(eq(payments.id, paymentId))
      .get();
    if (payment === undefined) {
      return "payment_not_found";
    }
    if (payment.voided) {
      return "already_voided";
    }
    const before = { method: payment.method, referenceNumber: payment.referenceNumber };
    const after = { method: correction.method, referenceNumber: correction.referenceNumber };
    if (before.method === after.method && before.referenceNumber === after.referenceNumber) {
      return "unchanged";
    }
    try {
      // Only while it isn't voided, so a void at the same moment wins and nothing is corrected
      const { changes } = gym
        .update(payments)
        .set(after)
        .where(and(eq(payments.id, paymentId), eq(payments.voided, false)))
        .run();
      if (changes === 0) {
        return "already_voided";
      }
    } catch (error) {
      // The same database rule as recordPayment's: another payment that isn't voided has it
      if (error instanceof Database.SqliteError && error.code === "SQLITE_CONSTRAINT_UNIQUE") {
        throw new HttpError(409, "reference_on_file");
      }
      throw error;
    }
    writeAudit(gym, {
      tableName: "payments",
      rowId: paymentId,
      action: "correct",
      account: { id: by.accountId, displayName: by.displayName },
      recordManilaDate: payment.manilaDate,
      reason,
      before,
      after,
    });
    return "corrected";
  });
}
