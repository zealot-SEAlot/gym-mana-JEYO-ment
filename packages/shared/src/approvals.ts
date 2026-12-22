// Requests that wait for staff approval (R65, R66, U24), shared by the door tablet, the desk, and
// the server. Self-service day passes are the first kind.
import { z } from "zod";

import { paymentSchema } from "./payments.ts";
import type { PaymentMethod } from "./payments.ts";

// waiting: the desk hasn't answered. expired: nobody answered in time (AE18)
export const APPROVAL_STATUSES = ["waiting", "approved", "rejected", "expired"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

// How long a request waits for the desk (R65)
export const REQUEST_MINUTES = 15;

/**
 * How a walk-in says they paid, on the door tablet: the desk's own payment rules, less cash, which
 * is paid at the desk. The receipt photo travels next to it, not in it.
 */
export const dayPassRequestSchema = paymentSchema.refine((payment) => payment.method !== "cash", {
  path: ["method"],
  message: "Pay cash at the front desk",
});

/** The reason a rejection needs; the tablet shows it to the walk-in. */
export const rejectRequestSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "Say why, so the walk-in knows what to do")
    .max(200, "Use at most 200 characters"),
});

/** One waiting request, as the desk sees it. */
export interface WaitingRequest {
  id: number;
  kind: "day_pass";
  method: PaymentMethod;
  referenceNumber: string;
  // UTC text
  requestedAt: string;
  expiresAt: string;
}

/** What the tablet hears about its own request. validOn is set once it is approved. */
export interface RequestAnswer {
  status: ApprovalStatus;
  rejectionReason: string | null;
  validOn: string | null;
}
