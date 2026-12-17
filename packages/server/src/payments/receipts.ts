// Photos of customers' GCash and Maya receipts on e-wallet payments (R64, KTD21). Built in U23.
// A receipt photo shows the customer's name and phone number, so it is personal data: it stays on
// the gym PC and is deleted after the number of days below.
import { z } from "zod";

import { registerSetting } from "../settings/settings.ts";

// ponytail: 30 days is a placeholder until the owner confirms it (plan, Outstanding Questions).
// At least 1 day, so the owner can still check today's receipts at closing; at most a year
export const receiptRetentionDays = registerSetting(
  "payments.receiptRetentionDays",
  z.number().int().min(1).max(365),
  30,
);
