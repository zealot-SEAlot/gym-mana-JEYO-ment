// Requests that wait for a staff member's answer at the desk (R65, R66, KTD21). Built in U24.
// Self-service day passes from the door tablet are the first kind.
import { APPROVAL_STATUSES } from "@jeyos/shared";
import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { accounts, devices } from "./accounts.ts";
import { dayPasses } from "./walkins.ts";

export const APPROVAL_KINDS = ["day_pass"] as const;

// Cash is paid at the desk, so a request is always GCash or Maya (R65)
export const APPROVAL_METHODS = ["gcash", "maya"] as const;

export const approvalRequests = sqliteTable(
  "approval_requests",
  {
    id: integer("id").primaryKey(),
    kind: text("kind", { enum: APPROVAL_KINDS }).notNull(),
    status: text("status", { enum: APPROVAL_STATUSES }).notNull().default("waiting"),
    method: text("method", { enum: APPROVAL_METHODS }).notNull(),
    // Exactly as the walk-in typed it. Approving copies it onto the payment
    referenceNumber: text("reference_number").notNull(),
    // Without spaces and in lower case, worked out by SQLite like the one on payments
    referenceNumberKey: text("reference_number_key").generatedAlwaysAs(
      sql`lower(replace(reference_number, ' ', ''))`,
      { mode: "virtual" },
    ),
    // The receipt photo's file name in the receipts folder. Needed while the request waits, since
    // staff check it before they answer. After that it is emptied: an approval moves the
    // photo to the payment, and a rejection or expiry lets the hourly cleanup delete it
    receiptFileName: text("receipt_file_name"),
    // The door tablet that asked, the only one that may read the answer. Revoking a tablet deletes
    // its devices row (R51), which empties this. A plain number would stay, and SQLite could give
    // the same number to the next tablet, which could then read this request
    deviceId: integer("device_id").references(() => devices.id, { onDelete: "set null" }),
    // UTC text, like every time in the database. The 15 minutes count from here
    requestedAt: text("requested_at").notNull(),
    // Who approved or rejected it, with a copy of their name then (R50, R66), and when. All empty
    // for a request that is waiting or expired, because nobody answered it
    decidedByAccountId: integer("decided_by_account_id").references(() => accounts.id),
    decidedByName: text("decided_by_name"),
    decidedAt: text("decided_at"),
    // What the tablet tells the walk-in after a rejection
    rejectionReason: text("rejection_reason"),
    // The pass an approval made. The tablet shows its QR code, and the pass leads to the payment
    dayPassId: integer("day_pass_id")
      .unique()
      .references(() => dayPasses.id),
  },
  (table) => [
    // The same transfer can't wait twice, even when two tablets send it at the same moment (AE19).
    // Only waiting requests count, so a walk-in can ask again after a rejection or an expiry. A
    // reference already on a payment is refused by the service, and by payments' own index
    uniqueIndex("approval_requests_waiting_reference")
      .on(table.referenceNumberKey)
      .where(sql`status = 'waiting'`),
    check("approval_requests_kind", sql`kind IN ('day_pass')`),
    check("approval_requests_method", sql`method IN ('gcash', 'maya')`),
    check("approval_requests_reference", sql`replace(reference_number, ' ', '') <> ''`),
    check(
      "approval_requests_receipt_while_waiting",
      sql`status <> 'waiting' OR receipt_file_name IS NOT NULL`,
    ),
    // Also refuses any status not named here. A rejection needs a reason that isn't only spaces
    check(
      "approval_requests_answer_matches_status",
      sql`(status IN ('waiting', 'expired') AND decided_by_account_id IS NULL AND decided_by_name IS NULL AND decided_at IS NULL AND rejection_reason IS NULL AND day_pass_id IS NULL) OR (status = 'approved' AND decided_by_account_id IS NOT NULL AND decided_by_name IS NOT NULL AND decided_at IS NOT NULL AND rejection_reason IS NULL AND day_pass_id IS NOT NULL) OR (status = 'rejected' AND decided_by_account_id IS NOT NULL AND decided_by_name IS NOT NULL AND decided_at IS NOT NULL AND rejection_reason IS NOT NULL AND trim(rejection_reason) <> '' AND day_pass_id IS NULL)`,
    ),
  ],
);
