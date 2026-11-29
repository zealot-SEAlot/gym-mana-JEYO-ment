// The walk-in part of the daily report (R21, R28, U9 plan step 3), for U11 to put together with
// the other sections. Each walk-in's day-pass payment and door entry, worked out from the records
// each time, never from stored totals, so a void or a back-entry changes the day on its own (R61).
import { and, asc, eq, inArray } from "drizzle-orm";

import type { GymReader } from "../membership/ledgers.ts";
import { checkIns } from "../schema/checkins.ts";
import { payments } from "../schema/payments.ts";
import { dayPasses } from "../schema/walkins.ts";

/**
 * One Manila day's day passes, oldest first: who sold each, for how much and how, when the
 * walk-in went through the door, and each time the desk let them back in (R20). Voided passes and
 * voided payments are left out, as are voided check-ins. A pass back-entered after an outage has
 * no door entry: the walk-in went in while the system was down (U13).
 */
export function walkInSection(gym: GymReader, manilaDate: string) {
  const sold = gym
    .select({
      dayPassId: dayPasses.id,
      amountCentavos: payments.amountCentavos,
      method: payments.method,
      referenceNumber: payments.referenceNumber,
      occurredAt: dayPasses.occurredAt,
      entryMode: dayPasses.entryMode,
      // The name copied when it was sold, so a renamed account shows as it was (R50)
      enteredByName: dayPasses.enteredByName,
    })
    .from(dayPasses)
    .innerJoin(payments, eq(payments.id, dayPasses.paymentId))
    .where(
      and(
        eq(dayPasses.manilaDate, manilaDate),
        eq(dayPasses.voided, false),
        eq(payments.voided, false),
      ),
    )
    .orderBy(asc(dayPasses.occurredAt), asc(dayPasses.id))
    .all();

  const entries = gym
    .select({
      dayPassId: checkIns.dayPassId,
      kind: checkIns.kind,
      occurredAt: checkIns.occurredAt,
      enteredByName: checkIns.enteredByName,
    })
    .from(checkIns)
    .where(
      and(
        inArray(
          checkIns.dayPassId,
          sold.map((pass) => pass.dayPassId),
        ),
        eq(checkIns.voided, false),
      ),
    )
    .orderBy(asc(checkIns.occurredAt), asc(checkIns.id))
    .all();

  const passes = sold.map((pass) => {
    const own = entries.filter((entry) => entry.dayPassId === pass.dayPassId);
    return {
      ...pass,
      // The one door entry (check_ins_pass_once), or null while the walk-in hasn't scanned in
      enteredDoorAt: own.find((entry) => entry.kind === "scan_using")?.occurredAt ?? null,
      // Desk re-admissions later that day, with the staff account that let them back in
      readmissions: own
        .filter((entry) => entry.kind === "override")
        .map(({ occurredAt, enteredByName }) => ({ occurredAt, enteredByName })),
    };
  });

  return {
    dayPasses: passes,
    incomeCentavos: passes.reduce((total, pass) => total + pass.amountCentavos, 0),
  };
}
