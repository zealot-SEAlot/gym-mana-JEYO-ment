// Walk-in day passes (R19, R20, R53, KTD19). Built in U9. A walk-in pays at the desk, and the
// payment and the pass are saved together in one transaction, so there is never a pass nobody
// paid for. The door takes a pass once on the day it was bought (checkin.service.ts). sellDayPass
// also takes U13's after-outage entries, and voidDayPass is for U12's corrections screen.
import { checkIns, dayPasses, payments } from "@jeyos/domain";
import type { PassOnDay } from "@jeyos/domain";
import type { Payment } from "@jeyos/shared";
import { and, eq } from "drizzle-orm";

import { writeAudit } from "../audit/audit-log.ts";
import type { GymDatabase } from "../db/client.ts";
import { newMemberCode } from "../members/codes.ts";
import { auditAfterOutageEntry, entryColumns } from "../payments/entry-context.ts";
import type { EntryAccount, EntryContext } from "../payments/entry-context.ts";
import { recordPayment, voidPayment } from "../payments/payments.service.ts";
import { dayPassPrice } from "../plans/plans.service.ts";
import { readSetting } from "../settings/settings.ts";

/** A sold pass: its id for the slip's QR picture, and the one day it is good for. */
export interface SoldDayPass {
  id: number;
  // For the receipt photo (U23)
  paymentId: number;
  validOn: string;
  amountCentavos: number;
}

/**
 * Sells one day pass at the owner's price (R19): the payment through recordPayment and the pass
 * with a new random token (R53), in one transaction. The pass is good only on the Manila day it
 * happened, worked out from the entry context's original time (KTD7), so an after-outage pass
 * from U13 counts on the paper log's day. Staff choose only how the walk-in paid, never the amount
 * (R4). Every refusal throws and saves nothing: EntryRefusedError for the R48 window, and
 * HttpError 409 "reference_on_file" for an e-wallet reference already on file (U6).
 */
export function sellDayPass(
  gym: GymDatabase,
  payment: Payment,
  context: EntryContext,
): SoldDayPass {
  return gym.transaction(() => {
    // The owner's price (U7's setting), always above zero, so every pass has a payment. The
    // payment copies it, so a new price changes only later passes
    const amountCentavos = readSetting(gym, dayPassPrice);
    const paymentId = recordPayment(gym, context, { ...payment, kind: "day_pass", amountCentavos });
    const columns = entryColumns(context);
    const { id } = gym
      .insert(dayPasses)
      .values({
        ...columns,
        // Same form as a member code: 128 random bits as 32 upper-case hex characters, so the
        // door reads both the same way, and nothing can work the token out (R53)
        token: newMemberCode(),
        paymentId,
      })
      .returning({ id: dayPasses.id })
      .get();
    // After-outage entries are audited (KTD9); one sold as it happens isn't
    auditAfterOutageEntry(gym, context, {
      tableName: "day_passes",
      rowId: id,
      after: { paymentId },
    });
    return { id, paymentId, validOn: columns.manilaDate, amountCentavos };
  });
}

/** The token printed in a pass's QR code, or null for no such pass. */
export function dayPassToken(gym: GymDatabase, dayPassId: number): string | null {
  return (
    gym.select({ token: dayPasses.token }).from(dayPasses).where(eq(dayPasses.id, dayPassId)).get()
      ?.token ?? null
  );
}

/** The pass with this token, or null when no pass has it. */
export function dayPassIdOf(gym: GymDatabase, token: string): number | null {
  return (
    gym.select({ id: dayPasses.id }).from(dayPasses).where(eq(dayPasses.token, token)).get()?.id ??
    null
  );
}

/**
 * What the check-in rules need to know about a pass (dayPassRefusal). A pass whose payment was
 * voided is voided too (R47), even if something voided only the payment.
 */
export function passOnDay(gym: GymDatabase, dayPassId: number): PassOnDay {
  const pass = gym
    .select({
      validOn: dayPasses.manilaDate,
      passVoided: dayPasses.voided,
      paymentVoided: payments.voided,
    })
    .from(dayPasses)
    .innerJoin(payments, eq(payments.id, dayPasses.paymentId))
    .where(eq(dayPasses.id, dayPassId))
    .get()!;
  const entry = gym
    .select({ id: checkIns.id })
    .from(checkIns)
    .where(
      and(
        eq(checkIns.dayPassId, dayPassId),
        eq(checkIns.kind, "scan_using"),
        eq(checkIns.voided, false),
      ),
    )
    .get();
  return {
    validOn: pass.validOn,
    voided: pass.passVoided || pass.paymentVoided,
    usedAtDoor: entry !== undefined,
  };
}

/**
 * Voids a day pass and its payment together, for U12's corrections screen (R41, R47, KTD19), so
 * the cash total and the pass's validity always move together: the door then refuses the pass as
 * not valid. Both rows stay, marked voided, each with an audit row saying who and why (KTD9). Its
 * entries stay on record, since the walk-in did go in. Only the owner may void; U12's route
 * checks that, as for voidPayment.
 */
export function voidDayPass(
  gym: GymDatabase,
  dayPassId: number,
  by: Pick<EntryAccount, "accountId" | "displayName">,
  reason: string,
): "voided" | "day_pass_not_found" | "already_voided" {
  return gym.transaction(() => {
    const pass = gym
      .select({ manilaDate: dayPasses.manilaDate, paymentId: dayPasses.paymentId })
      .from(dayPasses)
      .where(eq(dayPasses.id, dayPassId))
      .get();
    if (pass === undefined) {
      return "day_pass_not_found";
    }
    // Changes the row only if it isn't voided yet, so two voids at once void it once
    const { changes } = gym
      .update(dayPasses)
      .set({ voided: true })
      .where(and(eq(dayPasses.id, dayPassId), eq(dayPasses.voided, false)))
      .run();
    if (changes === 0) {
      return "already_voided";
    }
    writeAudit(gym, {
      tableName: "day_passes",
      rowId: dayPassId,
      action: "void",
      account: { id: by.accountId, displayName: by.displayName },
      recordManilaDate: pass.manilaDate,
      reason,
      before: { voided: false },
      after: { voided: true },
    });
    voidPayment(gym, pass.paymentId, by, reason);
    return "voided";
  });
}
