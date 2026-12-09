// Who is due an expiry reminder (R38, U19 steps 1 and 2). Pure: it reads only what it is given,
// never the clock, so the rules are tested without a database or a date.
import { addDays } from "@jeyos/shared";

/** A reminder shortly before the last day, and one once the membership has expired (R38). */
export type ReminderKind = "before" | "expired";

/**
 * An "expired" reminder goes out only in its first week. A later one would be news to nobody, like
 * one for each member who left months ago on the day reminders first go live.
 */
export const EXPIRED_REMINDER_DAYS = 7;

/** One member as the published copy has them. */
export interface CopyMember {
  id: number;
  email: string | null;
  expiresOn: string | null;
  // The newest answer to reminders, which the gym PC publishes only with the online backup (R8)
  reminders: boolean;
}

export interface DueReminder {
  memberId: number;
  kind: ReminderKind;
  // The last active day the reminder is about. A renewal moves it, and the send log is kept per
  // date, so a new date gets reminders of its own
  expiresOn: string;
  email: string;
}

// Which reminder is due on a day for a last active day, if any. Dates are YYYY-MM-DD, so comparing
// the text compares the days
function kindDue(expiresOn: string, day: string, daysBefore: number): ReminderKind | null {
  // The expiry date is the last active day (R55), so the member is expired from the day after
  const expiredFrom = addDays(expiresOn, 1);
  if (day >= expiredFrom) {
    return day < addDays(expiredFrom, EXPIRED_REMINDER_DAYS) ? "expired" : null;
  }
  return day >= addDays(expiresOn, -daysBefore) ? "before" : null;
}

/**
 * The reminders due by the copy's heartbeat day: the Manila day of the moment the gym PC last read
 * its database. Using that day, not today's, is what keeps reminders true (R38). The copy shows
 * every renewal paid by then, so a member who renewed has a later date and isn't due, and a
 * reminder that came due while the gym PC was off waits until a copy from that day or later
 * arrives. A member without the reminders answer or without an email gets none.
 */
export function dueReminders(
  members: readonly CopyMember[],
  heartbeatDay: string,
  daysBefore: number,
): DueReminder[] {
  const due: DueReminder[] = [];
  for (const { id, email, expiresOn, reminders } of members) {
    if (!reminders || email === null || expiresOn === null) {
      continue;
    }
    const kind = kindDue(expiresOn, heartbeatDay, daysBefore);
    if (kind !== null) {
      due.push({ memberId: id, kind, expiresOn, email });
    }
  }
  return due;
}
