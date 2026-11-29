// The entry contract every record of money or visits shares (KTD19, R46, R48). Built in U6.
// An entry context says who is typing the record in, when it really happened, and whether it is
// typed in as it happens or afterward from the paper log. The R48 window is checked here, once,
// so payments (U6), check-ins (U5), renewals (U7), day passes (U9), and sales and stock (U10)
// can't each check it a little differently. Nothing here is about payments: any of them imports it.
import { manilaDate } from "@jeyos/shared";

import { writeAudit } from "../audit/audit-log.ts";
import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { enteredNow } from "../db/record-columns.ts";
import { HttpError } from "../http/errors.ts";

// A normal entry happens now. A few minutes of slack covers a form filled in at the counter
// while the member pays; anything older is typed in from the paper log as an after-outage entry
export const NORMAL_ENTRY_SLACK_MINUTES = 5;

// R48: staff can back-enter only the last 24 hours. Anything older needs the owner, who has no limit
export const STAFF_BACK_ENTRY_HOURS = 24;

/** Who is typing the record in. The role decides how far back they may go (R48). */
export type EntryAccount = Pick<SignedIn, "accountId" | "role" | "displayName">;

/** One record's entry context (KTD19). Build a normal one with normalEntry. */
export interface EntryContext {
  by: EntryAccount;
  // "after_outage" marks a record typed in later from the paper log (R46, U13)
  mode: "normal" | "after_outage";
  // When it really happened. For an after-outage entry, the time written on the paper log. This
  // time, not the typing time, decides its Manila date, renewal dating, and once-per-day (R48)
  occurredAt: Date;
  // When it is being typed in: the server's clock, never a time the screen sends
  enteredAt: Date;
}

/** A record typed in as it happens. */
export function normalEntry(by: EntryAccount, now: Date): EntryContext {
  return { by, mode: "normal", occurredAt: now, enteredAt: now };
}

/** Why a context was refused. Each is also the error code the screen gets. */
export type EntryRefusal =
  // Nothing can have happened after now
  | "entry_in_future"
  // A normal entry from more than a few minutes ago: type it in as an after-outage entry
  | "entry_needs_after_outage"
  // A staff after-outage entry from more than 24 hours ago: the owner must enter it (R48, AE13)
  | "entry_needs_owner";

/**
 * The R48 window, as a check that saves nothing: null when the context may be saved. U13 calls
 * this first to store a refused back-entry with its audit row, so no paper record is lost silently.
 */
export function entryRefusal(context: EntryContext): EntryRefusal | null {
  const ageMs = context.enteredAt.getTime() - context.occurredAt.getTime();
  if (ageMs < 0) {
    return "entry_in_future";
  }
  if (context.mode === "normal" && ageMs > NORMAL_ENTRY_SLACK_MINUTES * 60 * 1000) {
    return "entry_needs_after_outage";
  }
  if (
    context.mode === "after_outage" &&
    context.by.role !== "owner" &&
    ageMs > STAFF_BACK_ENTRY_HOURS * 60 * 60 * 1000
  ) {
    return "entry_needs_owner";
  }
  return null;
}

// 403 tells the screen this account may not do this, like the route guard's; the other two are
// fixable by changing the time or the kind of entry
const REFUSAL_STATUS: Record<EntryRefusal, number> = {
  entry_in_future: 422,
  entry_needs_after_outage: 422,
  entry_needs_owner: 403,
};

/**
 * Thrown by entryColumns. It is an HttpError, so a route needs no code of its own to answer it,
 * and throwing it inside the caller's transaction rolls back everything saved before it.
 */
export class EntryRefusedError extends HttpError {
  readonly reason: EntryRefusal;

  constructor(reason: EntryRefusal) {
    super(REFUSAL_STATUS[reason], reason);
    this.reason = reason;
  }
}

/**
 * Checks the R48 window and returns the shared record columns (KTD7) to spread into the insert:
 *   tx.insert(payments).values({ ...entryColumns(context), kind, ... })
 * The Manila date comes from the original time, so a 7:00 AM paper check-in typed in at noon the
 * next day still counts on its own day. Throws EntryRefusedError when the window refuses it.
 */
export function entryColumns(context: EntryContext) {
  const refusal = entryRefusal(context);
  if (refusal !== null) {
    throw new EntryRefusedError(refusal);
  }
  return {
    ...enteredNow(context.by, context.enteredAt),
    occurredAt: context.occurredAt.toISOString(),
    manilaDate: manilaDate(context.occurredAt),
    entryMode: context.mode,
  };
}

/**
 * Writes the back_entry audit row an after-outage entry needs (KTD9), and nothing for a normal
 * one. Call it right after the insert, inside the same transaction, with the new row's id. Pass
 * the database itself, not Drizzle's tx: writeAudit reads the connection under it ($client)
 */
export function auditAfterOutageEntry(
  gym: GymDatabase,
  context: EntryContext,
  record: { tableName: string; rowId: number; after: Record<string, unknown> },
): void {
  if (context.mode !== "after_outage") {
    return;
  }
  writeAudit(gym, {
    tableName: record.tableName,
    rowId: record.rowId,
    action: "back_entry",
    account: { id: context.by.accountId, displayName: context.by.displayName },
    recordManilaDate: manilaDate(context.occurredAt),
    after: record.after,
  });
}
