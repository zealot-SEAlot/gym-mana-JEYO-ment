// One payment service for every peso the gym takes: memberships, day passes, and sales (R27,
// KTD19). Built in U6. It never runs on its own: renewals (U7), day passes (U9), and sales (U10)
// call recordPayment inside their own transaction, so a payment is saved together with what it
// paid for, or not at all. The owner's corrections (U12) call voidPayment the same way.
import { payments } from "@jeyos/domain";
import type { PAYMENT_KINDS } from "@jeyos/domain";
import type { Payment } from "@jeyos/shared";
import Database from "better-sqlite3";
import { and, asc, eq } from "drizzle-orm";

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

/** Every payment on one Manila day, voided ones included, in the order they happened. */
export function paymentsOn(gym: GymDatabase, manilaDate: string) {
  return gym
    .select({
      id: payments.id,
      kind: payments.kind,
      amountCentavos: payments.amountCentavos,
      method: payments.method,
      referenceNumber: payments.referenceNumber,
      occurredAt: payments.occurredAt,
      entryMode: payments.entryMode,
      voided: payments.voided,
      // The name copied when it was entered, so a renamed account shows as it was (R50)
      enteredByName: payments.enteredByName,
    })
    .from(payments)
    .where(eq(payments.manilaDate, manilaDate))
    .orderBy(asc(payments.occurredAt), asc(payments.id))
    .all();
}
