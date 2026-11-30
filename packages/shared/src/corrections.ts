// The owner's voids and corrections (R41, U12). Each one needs a reason, which goes in its audit
// row with who made it and when (KTD9), so the daily report can say why a total moved (R61).
import { z } from "zod";

import { paymentSchema } from "./payments.ts";

const reason = z
  .string()
  .trim()
  .min(1, "Say why, like: rang up twice")
  .max(200, "Use at most 200 characters");

/** Voiding any record: a sale, payment, check-in, day pass, restock, or carried-over date. */
export const voidSchema = z.object({ reason });

export type VoidForm = z.infer<typeof voidSchema>;

// A payment typed in with the wrong method or reference number (U12 step 4). The amount never
// changes here: it comes from what was paid for (R4). safeExtend keeps paymentSchema's rules, so
// an e-wallet payment still needs its reference number and cash has none
export const correctPaymentSchema = paymentSchema.safeExtend({ reason });

export type CorrectPayment = z.infer<typeof correctPaymentSchema>;
