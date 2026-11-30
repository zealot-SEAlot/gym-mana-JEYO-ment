// Typing in the paper log after a power cut (R46, R48, F6, U13). Each paper record goes to the
// service that owns it, with an after-outage entry context (KTD19): checkInAtDesk (U5),
// renewMember (U7), sellDayPass (U9), and recordSale (U10). Those services check the R48 window,
// date the record by the paper log's time, and write its back_entry audit row, so this file only
// orchestrates them. What it adds: a refused paper record is stored as a back_entry_refused audit
// row, so nothing on paper is lost silently, and the renewal preview of the expiry before and after.
import { expiryDate, ledgersOf, plans } from "@jeyos/domain";
import { fromManilaTime, manilaDate } from "@jeyos/shared";
import type { PaperCheckIn, PaperDayPass, PaperRenewal, PaperSale } from "@jeyos/shared";
import { eq } from "drizzle-orm";

import { writeAudit } from "../audit/audit-log.ts";
import { checkInAtDesk } from "../checkins/checkin.service.ts";
import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { renewMember } from "../membership/ledger.ts";
import type { EntryAccount, EntryContext } from "../payments/entry-context.ts";
import { recordSale } from "../sales/sales.service.ts";
import { sellDayPass } from "../walkins/daypass.service.ts";

/**
 * Saves one paper record through its owning service. Any refusal the service answers with (the
 * R48 window, a member already checked in that day, a reference already on file, and so on) is
 * stored as a back_entry_refused audit row with what was on paper and why, then thrown on, so
 * the screen says why too. The service's own transaction has rolled back by then, so the refusal
 * is saved in a transaction of its own. U11's report lists these rows (outageSection).
 */
function backEnter<T>(
  gym: GymDatabase,
  by: EntryAccount,
  now: Date,
  tableName: string,
  { occurredAt, ...paper }: { occurredAt: string },
  save: (context: EntryContext) => T,
): T {
  // The shared schema has already checked that this is a real Manila time
  const context: EntryContext = {
    by,
    mode: "after_outage",
    occurredAt: fromManilaTime(occurredAt)!,
    // The server's clock, never a time the screen sends (KTD19)
    enteredAt: now,
  };
  try {
    return save(context);
  } catch (error) {
    // Anything else, like the clock guard (KTD7) or a bug, is not about the paper record
    if (!(error instanceof HttpError) || error.status >= 500) {
      throw error;
    }
    gym.transaction(() => {
      writeAudit(gym, {
        tableName,
        // Nothing was saved, so there is no row to point at (audit_log_row_unless_refused)
        rowId: null,
        action: "back_entry_refused",
        account: { id: by.accountId, displayName: by.displayName },
        // The day it would have had, so it is listed on that day's report
        recordManilaDate: manilaDate(context.occurredAt),
        reason: error.code,
        after: { ...paper, occurredAt: context.occurredAt.toISOString() },
      });
    });
    throw error;
  }
}

// What each check-in refusal answers, as checkin.routes.ts does: 404 for a member who isn't
// there, 409 for a rule that says no
function checkedIn(result: ReturnType<typeof checkInAtDesk>): void {
  if (result !== "checked_in") {
    throw new HttpError(result === "member_not_found" ? 404 : 409, result);
  }
}

/** A member's visit from the paper log (R46, AE10). It uses up that day's scan (KTD8). */
export function backEnterCheckIn(
  gym: GymDatabase,
  by: EntryAccount,
  now: Date,
  form: PaperCheckIn,
): void {
  backEnter(gym, by, now, "check_ins", form, (context) => {
    checkedIn(checkInAtDesk(gym, form.memberId, context));
  });
}

/** A renewal from the paper log, dated by the paper's time for on-time renewal (R11, AE12). */
export function backEnterRenewal(
  gym: GymDatabase,
  by: EntryAccount,
  now: Date,
  { occurredAt, ...renewal }: PaperRenewal,
): ReturnType<typeof renewMember> {
  return backEnter(gym, by, now, "renewals", { occurredAt, ...renewal }, (context) =>
    renewMember(gym, context, renewal),
  );
}

/** A walk-in's day pass from the paper log, good on the paper's day (R19). */
export function backEnterDayPass(
  gym: GymDatabase,
  by: EntryAccount,
  now: Date,
  { occurredAt, ...payment }: PaperDayPass,
): ReturnType<typeof sellDayPass> {
  return backEnter(gym, by, now, "day_passes", { occurredAt, ...payment }, (context) =>
    sellDayPass(gym, payment, context),
  );
}

/** A sale from the paper log, whose stock moves on the paper's day (R61, AE13). */
export function backEnterSale(
  gym: GymDatabase,
  by: EntryAccount,
  now: Date,
  { occurredAt, ...sale }: PaperSale,
): ReturnType<typeof recordSale> {
  return backEnter(gym, by, now, "sales", { occurredAt, ...sale }, (context) =>
    recordSale(gym, context, sale),
  );
}

/**
 * What a paper renewal would do, saving nothing, so the screen shows it before staff save it
 * (U13 plan step 4): the member's expiry now and after, and whether the member already paid in
 * the system for a later time, which may be a double payment. The expiry replay decides "after"
 * the same way it will once saved (KTD8). Throws 404 member_not_found or plan_not_found.
 */
export function renewalPreview(
  gym: GymDatabase,
  form: Pick<PaperRenewal, "memberId" | "planId" | "occurredAt">,
): { expiresBefore: string | null; expiresAfter: string | null; paidSince: boolean } {
  const ledger = ledgersOf(gym, { memberIds: [form.memberId] }).get(form.memberId);
  if (ledger === undefined) {
    throw new HttpError(404, "member_not_found");
  }
  const plan = gym.select().from(plans).where(eq(plans.id, form.planId)).get();
  if (plan === undefined) {
    throw new HttpError(404, "plan_not_found");
  }
  const occurredAt = fromManilaTime(form.occurredAt)!.toISOString();
  const paper = {
    // After every saved row, as a new row would be
    id: Number.MAX_SAFE_INTEGER,
    occurredAt,
    manilaDate: manilaDate(new Date(occurredAt)),
    planLength: plan.length,
    planLengthUnit: plan.lengthUnit,
  };
  return {
    expiresBefore: expiryDate(ledger),
    expiresAfter: expiryDate({ ...ledger, renewals: [...ledger.renewals, paper] }),
    paidSince: ledger.renewals.some((renewal) => renewal.occurredAt > occurredAt),
  };
}
