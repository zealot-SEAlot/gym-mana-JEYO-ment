// Power-cut requests (R45, R46, R48, U13), shared so the screens and the server agree. A paper
// record is the desk form it would have been, plus the time written on the paper log.
import { z } from "zod";

import { deskCheckInSchema } from "./checkins.ts";
import { paymentSchema } from "./payments.ts";
import { renewalSchema } from "./plans.ts";
import { saleSchema } from "./sales.ts";
import { fromManilaTime } from "./time.ts";

// The time on the paper log as a Manila wall-clock time, like "2026-09-30T17:00", which is what a
// date-and-time box gives. It stays text here; the server turns it into the moment with
// fromManilaTime, so a phone set to another time zone can't move it (KTD7)
const occurredAt = z
  .string("Enter the date and time on the paper log")
  .refine((text) => fromManilaTime(text) !== null, "Enter the date and time on the paper log");

const onPaper = { occurredAt };

// The four paper records R46 names: a member's visit, a renewal, a walk-in's day pass, and a sale.
// safeExtend keeps the payment rules about reference numbers (payments.ts)
export const paperCheckInSchema = deskCheckInSchema.extend(onPaper);
export const paperRenewalSchema = renewalSchema.safeExtend(onPaper);
export const paperDayPassSchema = paymentSchema.safeExtend(onPaper);
export const paperSaleSchema = saleSchema.safeExtend(onPaper);

export type PaperCheckIn = z.infer<typeof paperCheckInSchema>;
export type PaperRenewal = z.infer<typeof paperRenewalSchema>;
export type PaperDayPass = z.infer<typeof paperDayPassSchema>;
export type PaperSale = z.infer<typeof paperSaleSchema>;

// The owner's closing time (R45): when the desk is asked to print the member list for a power
// cut, and when U11's report counts a later entry as changed after closing. 24-hour HH:mm
export const closingTimeSchema = z.object({
  closingTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time like 21:00"),
});
