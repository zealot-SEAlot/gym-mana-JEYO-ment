// How a payment was made (R27, U6), shared so every screen that takes money and the server agree.
// The amount is never typed here: the server takes it from the plan, the day-pass price, or the
// sale's lines, so staff can't charge a different price (R4).
import { z } from "zod";

// Cash, or an e-wallet: GCash or Maya (R27, schema session block 4). Here in shared so the
// database schema and the payment forms use the same three names, like ACCOUNT_ROLES
export const PAYMENT_METHODS = ["cash", "gcash", "maya"] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * The payment part of a renewal, day-pass, or sale form. U7, U9, and U10 add their own fields with
 * paymentSchema.safeExtend({ ... }), which keeps the two rules below; plain extend would drop them.
 * The fields stay at the top level, so a refused reference is named on its own box (validate.ts).
 */
export const paymentSchema = z
  .object({
    method: z.enum(PAYMENT_METHODS, "Choose cash, GCash, or Maya"),
    // Exactly as staff typed it, apart from spaces at either end. The server ignores every space
    // and upper and lower case when it checks that the number isn't already on file (block 4)
    referenceNumber: z
      .string()
      .trim()
      .max(40, "Use at most 40 characters")
      // GCash and Maya references are letters and digits. Spaces are fine, but nothing else: the
      // database's duplicate check strips only plain spaces, so a tab, a non-breaking space, or an
      // invisible zero-width space pasted from a receipt would make the same transfer look new
      .regex(/^[A-Za-z0-9 ]*$/, "Use only letters, digits, and spaces")
      // A blank box is no reference
      .transform((typed) => (typed === "" ? null : typed))
      // The screen sends its own checked result, where a blank reference is already null
      .nullable(),
  })
  // The database refuses both of these too (payments_reference_for_e_wallet); these name the box
  .refine((payment) => payment.method === "cash" || payment.referenceNumber !== null, {
    path: ["referenceNumber"],
    message: "Type the reference number from the GCash or Maya receipt",
  })
  // The screen hides the box for cash and sends none
  .refine((payment) => payment.method !== "cash" || payment.referenceNumber === null, {
    path: ["referenceNumber"],
    message: "A cash payment has no reference number",
  });

export type Payment = z.infer<typeof paymentSchema>;

const RETENTION_DAYS = "Enter a whole number of days from 1 to 365";

// How many days the gym keeps receipt photos (R64, U23), set by the owner. At least 1 day, so
// today's receipts can still be checked at closing; at most a year
export const receiptRetentionSchema = z.object({
  days: z.int(RETENTION_DAYS).min(1, RETENTION_DAYS).max(365, RETENTION_DAYS),
});
