// One Manila day's payments (R27, R28), for the desk's payment list (U6) and the daily report's
// cash and e-wallet totals (U11). Built in U6 on the server; U11 moved it here, as U7 did the
// ledger query, so the daily report and the publish job (KTD13) read the same list.
import { asc, eq } from "drizzle-orm";

import type { GymReader } from "../membership/ledgers.ts";
import { payments } from "../schema/payments.ts";

/** Every payment on one Manila day, voided ones included, in the order they happened. */
export function paymentsOn(gym: GymReader, manilaDate: string) {
  return gym
    .select({
      id: payments.id,
      kind: payments.kind,
      amountCentavos: payments.amountCentavos,
      method: payments.method,
      referenceNumber: payments.referenceNumber,
      occurredAt: payments.occurredAt,
      entryMode: payments.entryMode,
      voided: payments.voided,
      // The name copied when it was entered, so a renamed account shows as it was (R50)
      enteredByName: payments.enteredByName,
    })
    .from(payments)
    .where(eq(payments.manilaDate, manilaDate))
    .orderBy(asc(payments.occurredAt), asc(payments.id))
    .all();
}
