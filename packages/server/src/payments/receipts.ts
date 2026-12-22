// Photos of customers' GCash and Maya receipts on e-wallet payments (R64, KTD21). Built in U23.
// A receipt photo shows the customer's name and phone number, so it is personal data: it stays on
// the gym PC and is deleted after the number of days below.
//
// Receipts live in photos/receipts. The cloud backup (U16) copies only photos/online-backup, so
// receipts never leave the gym PC, and the pre-update copy (U20) copies the whole photos folder,
// so a rolled-back update keeps them.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { approvalRequests, payments } from "@jeyos/domain";
import { receiptRetentionSchema } from "@jeyos/shared";
import { and, eq, isNotNull, lt } from "drizzle-orm";

import { writeAudit } from "../audit/audit-log.ts";
import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { readSetting, registerSetting } from "../settings/settings.ts";

// ponytail: 30 days is a placeholder until the owner confirms it (plan, Outstanding Questions).
// The owner changes it on the Receipt photos screen
export const receiptRetentionDays = registerSetting(
  "payments.receiptRetentionDays",
  receiptRetentionSchema.shape.days,
  30,
);

// The longest edge kept for preparePhoto (members/photos.ts). A phone screenshot is about 2400
// pixels tall; 1600 keeps the reference number and amount readable at around 200 KB
export const RECEIPT_SIDE = 1600;

export function receiptsFolder(photosDir: string): string {
  return join(photosDir, "receipts");
}

/**
 * Writes a JPEG from preparePhoto into the receipts folder and returns its new name. The name is
 * made here, never taken from the upload (KTD2). owner is the payment's id, or "request" for a
 * self-service request, which has no payment yet (U24).
 */
export function writeReceiptFile(photosDir: string, owner: number | "request", jpeg: Buffer) {
  const folder = receiptsFolder(photosDir);
  const fileName = `${String(owner)}-${randomBytes(16).toString("hex")}.jpg`;
  mkdirSync(folder, { recursive: true });
  // "wx" refuses to overwrite a file, though a random name never repeats in practice
  writeFileSync(join(folder, fileName), jpeg, { flag: "wx" });
  return fileName;
}

export function deleteReceiptFile(photosDir: string, fileName: string): void {
  rmSync(join(receiptsFolder(photosDir), fileName), { force: true });
}

/**
 * Saves a JPEG from preparePhoto(upload, RECEIPT_SIDE) as the payment's receipt photo (R64).
 * Only a GCash or Maya payment that isn't voided takes one. The first receipt needs no audit row,
 * like recording the payment itself. Replacing one writes a `correct` audit row with the old and
 * new file names, filed under the payment's day, so a receipt swapped after closing marks that
 * day's report as changed (R61). The old file is deleted once the new one is saved.
 *
 * Like saveMemberPhoto, the file is written before the row points at it, so a power cut can leave an extra file but never a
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
  const before = payment.receiptFileName;
  const fileName = writeReceiptFile(photosDir, paymentId, jpeg);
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
    deleteReceiptFile(photosDir, fileName);
    throw error;
  }
  if (before !== null) {
    deleteReceiptFile(photosDir, before);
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

// The names writeReceiptFile makes. The cleanup deletes nothing else that ends up in the folder
const RECEIPT_FILE = /^(?:\d+|request)-[0-9a-f]{32}\.jpg$/;

/**
 * Deletes the receipt photos of payments entered more than receiptRetentionDays ago, voided ones
 * too, and leaves the payments themselves as they were (R64). Returns how many files it deleted.
 *
 * Age counts from when the payment was entered, not when it happened, so a receipt added to an
 * old paper-log payment (U13) isn't deleted within the hour. The rows let go of their files first;
 * then every receipt file no row points at is deleted. That also removes a file left behind by a
 * power cut, one Windows had locked during the last run, or the photo of a request that was
 * rejected or expired (U24). A waiting request still points at its photo, so that one stays.
 *
 * No audit row: nobody acted, so there is no account to name, and a `correct` row would mark each
 * month-old report as changed after closing (R61). index.ts logs the count instead.
 */
export function deleteExpiredReceipts(gym: GymDatabase, photosDir: string, now: Date): number {
  const days = readSetting(gym, receiptRetentionDays);
  const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
  gym
    .update(payments)
    .set({ receiptFileName: null })
    .where(and(isNotNull(payments.receiptFileName), lt(payments.enteredAt, cutoff)))
    .run();
  const folder = receiptsFolder(photosDir);
  if (!existsSync(folder)) {
    return 0;
  }
  const kept = new Set(
    [
      ...gym.select({ name: payments.receiptFileName }).from(payments).all(),
      ...gym.select({ name: approvalRequests.receiptFileName }).from(approvalRequests).all(),
    ].map(({ name }) => name),
  );
  const expired = readdirSync(folder).filter((name) => RECEIPT_FILE.test(name) && !kept.has(name));
  for (const name of expired) {
    rmSync(join(folder, name), { force: true });
  }
  return expired.length;
}
