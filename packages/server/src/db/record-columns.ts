// Fills the shared record columns (KTD7, R50) for a record the signed-in account enters now.
// Spread into an insert: tx.insert(members).values({ ...enteredNow(signedIn, now), code })
import { manilaDate } from "@jeyos/shared";

import type { SignedIn } from "../auth/sessions.ts";

/**
 * A record typed in as it happens, for records with no back-entry, like a new member. Payments,
 * check-ins, renewals, day passes, sales, and stock use entryColumns (payments/entry-context.ts)
 * instead, which also takes after-outage entries and checks the R48 window (KTD19).
 */
export function enteredNow(by: Pick<SignedIn, "accountId" | "displayName">, now: Date) {
  return {
    occurredAt: now.toISOString(),
    enteredAt: now.toISOString(),
    manilaDate: manilaDate(now),
    entryMode: "normal" as const,
    enteredByAccountId: by.accountId,
    // A copy, so renaming the account later leaves this record as it was (R50)
    enteredByName: by.displayName,
  };
}
