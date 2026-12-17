// Photos of customers' GCash and Maya receipts on e-wallet payments (R64, KTD21). Built in U23.
// A receipt photo shows the customer's name and phone number, so it is personal data: it stays on
// the gym PC and is deleted after the number of days below.
//
// Receipts live in photos/receipts. The cloud backup (U16) copies only photos/online-backup, so
// receipts never leave the gym PC, and the pre-update copy (U20) copies the whole photos folder,
// so a rolled-back update keeps them.
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { payments } from "@jeyos/domain";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { writeAudit } from "../audit/audit-log.ts";
import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { registerSetting } from "../settings/settings.ts";

// ponytail: 30 days is a placeholder until the owner confirms it (plan, Outstanding Questions).
// At least 1 day, so the owner can still check today's receipts at closing; at most a year
export const receiptRetentionDays = registerSetting(
  "payments.receiptRetentionDays",
  z.number().int().min(1).max(365),
  30,
);

// The longest edge kept for preparePhoto (members/photos.ts). A phone screenshot is about 2400
// pixels tall; 1600 keeps the reference number and amount readable at around 200 KB
export const RECEIPT_SIDE = 1600;

export function receiptsFolder(photosDir: string): string {
  return join(photosDir, "receipts");
}

/**
 * Saves a JPEG from preparePhoto(upload, RECEIPT_SIDE) as the payment's receipt photo (R64).
 * Only a GCash or Maya payment that isn't voided takes one. The first receipt needs no audit row,
 * like recording the payment itself. Replacing one writes a `correct` audit row with the old and
 * new file names, filed under the payment's day, so a receipt swapped after closing marks that
 * day's report as changed (R61). The old file is deleted once the new one is saved.
 *
 * Like saveMemberPhoto: the file name is made here, never taken from the upload (KTD2), the file
 * is written before the row points at it, so a power cut can leave an extra file but never a
 * missing receipt, and everything is synchronous, so two uploads for one payment can't interleave.
 */
export function saveReceipt(
  gym: GymDatabase,
  photosDir: string,
  paymentId: number,
  jpeg: Buffer,
  by: Pick<SignedIn, "accountId" | "displayName">,
): "saved" | "payment_not_found" | "not_e_wallet" | "payment_voided" {
  const payment = gym
    .select({
      method: payments.method,
      voided: payments.voided,
      manilaDate: payments.manilaDate,
      receiptFileName: payments.receiptFileName,
    })
    .from(payments)
    .where(eq(payments.id, paymentId))
    .get();
  if (payment === undefined) {
    return "payment_not_found";
  }
  // A cash payment has no e-wallet receipt to photograph (R64)
  if (payment.method === "cash") {
    return "not_e_wallet";
  }
  if (payment.voided) {
    return "payment_voided";
  }
  const folder = receiptsFolder(photosDir);
  const fileName = `${String(paymentId)}-${randomBytes(16).toString("hex")}.jpg`;
  const before = payment.receiptFileName;
  mkdirSync(folder, { recursive: true });
  // "wx" refuses to overwrite a file, though a random name never repeats in practice
  writeFileSync(join(folder, fileName), jpeg, { flag: "wx" });
  try {
    gym.transaction(() => {
      gym
        .update(payments)
        .set({ receiptFileName: fileName })
        .where(eq(payments.id, paymentId))
        .run();
      if (before !== null) {
        writeAudit(gym, {
          tableName: "payments",
          rowId: paymentId,
          action: "correct",
          account: { id: by.accountId, displayName: by.displayName },
          recordManilaDate: payment.manilaDate,
          reason: "Receipt photo replaced",
          before: { receiptFileName: before },
          after: { receiptFileName: fileName },
        });
      }
    });
  } catch (error) {
    // Nothing saved: the payment keeps the receipt it had
    rmSync(join(folder, fileName), { force: true });
    throw error;
  }
  if (before !== null) {
    rmSync(join(folder, before), { force: true });
  }
  return "saved";
}

/** The full path of the payment's receipt photo, or null when it has none or doesn't exist. */
export function receiptPath(gym: GymDatabase, photosDir: string, paymentId: number): string | null {
  const payment = gym
    .select({ receiptFileName: payments.receiptFileName })
    .from(payments)
    .where(eq(payments.id, paymentId))
    .get();
  if (payment?.receiptFileName == null) {
    return null;
  }
  return join(receiptsFolder(photosDir), payment.receiptFileName);
}
