// Plans, renewals, and membership status (R6, R10, R11, U7), shared so the owner's Plans screen,
// the desk's Renew screen, and the server agree on every rule.
import { z } from "zod";

import { pesosToCentavos } from "./money.ts";
import { paymentSchema } from "./payments.ts";
import { PLAN_LENGTH_UNITS } from "./time.ts";

// What R10's color shows. The screens always put the word beside the color, so status never
// depends on color alone (U7 plan step 4)
export const MEMBERSHIP_STATUSES = ["active", "expiring_soon", "expired"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const STATUS_WORDS: Record<MembershipStatus, string> = {
  active: "Active",
  expiring_soon: "Expiring soon",
  expired: "Expired",
};

// R10: 7 days or fewer left is expiring soon
export const EXPIRING_SOON_DAYS = 7;

/**
 * A price typed in pesos, like "800" or "800.50". It stays text, which the server turns into
 * centavos with pesosToCentavos (KTD7), so the screen's checked result is checked again the same
 * way. At most ₱999,999.99, and more than ₱0: a payment can't be ₱0 (U6), so a free plan would
 * leave its renewal with no payment, which renewals.payment_id doesn't allow (U7a decision).
 */
export const priceSchema = z
  .string()
  .trim()
  // abort: a price that isn't a number stops here, so the check below only sees numbers
  .regex(/^\d{1,6}(\.\d{1,2})?$/, { error: "Enter a price like 800 or 800.50", abort: true })
  .refine((typed) => pesosToCentavos(typed) > 0, "The price must be more than ₱0");

// A new plan: a name, a price, and a length in days or months, like 3 months (R6)
export const planSchema = z.object({
  name: z.string().trim().min(1, "Enter the plan's name").max(40, "Use at most 40 characters"),
  price: priceSchema,
  length: z
    .number("Enter a whole number")
    .int("Enter a whole number")
    .min(1, "Enter at least 1")
    .max(999, "Enter at most 999"),
  lengthUnit: z.enum(PLAN_LENGTH_UNITS, "Choose days or months"),
});

export type PlanForm = z.infer<typeof planSchema>;

// Editing a plan changes only later renewals, since each renewal keeps its own copy (R7, R60).
// A plan is retired, never deleted, so its old renewals still point at it (R60)
export const editPlanSchema = planSchema.extend({ retired: z.boolean() });

export type EditPlanForm = z.infer<typeof editPlanSchema>;

// The walk-in day-pass price the owner sets beside the plans (R6, KTD18)
export const dayPassPriceSchema = z.object({ price: priceSchema });

// Staff renew a member on a plan and say how it was paid. The amount comes from the plan, never
// from the screen (R4, U6). safeExtend keeps paymentSchema's reference-number rules
export const renewalSchema = paymentSchema.safeExtend({
  memberId: z.number().int().positive(),
  planId: z.number("Choose a plan").int().positive("Choose a plan"),
});

export type RenewalForm = z.infer<typeof renewalSchema>;
