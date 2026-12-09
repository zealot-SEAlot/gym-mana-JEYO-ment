// The reminder job (R38, U19 step 3): sends the reminders the live copy says are due, once each,
// keeping a send log in the service's own database, which swaps never touch (KTD13).
import { GYM_NAME, manilaDate } from "@jeyos/shared";
import type Database from "better-sqlite3";

import { gymDay } from "../owner-views.ts";
import type { LiveCopy } from "../restore-latest.ts";
import type { ReminderEmail, ReminderSender } from "./providers.ts";
import { dueReminders } from "./schedule.ts";
import type { DueReminder } from "./schedule.ts";

/** The email for a reminder: the gym's name and the date, and nothing else about the member. */
export function reminderEmail({ kind, expiresOn, email }: DueReminder): ReminderEmail {
  const date = gymDay(expiresOn);
  return {
    to: email,
    subject: `Your ${GYM_NAME} membership`,
    text:
      kind === "before"
        ? `Your ${GYM_NAME} membership's last day is ${date}. Renew at the front desk to keep training.`
        : `Your ${GYM_NAME} membership's last day was ${date}. Renew at the front desk to come back.`,
  };
}

interface MemberRow {
  id: number;
  email: string | null;
  expires_on: string | null;
  reminders: number;
}

/**
 * Sends every due reminder not sent before, and returns how many went out. A reminder the provider
 * refuses is tried again at the next run; the others still go out.
 */
export async function sendReminders(
  onlineDb: Database.Database,
  copy: LiveCopy,
  sender: ReminderSender,
  daysBefore: number,
  now: Date,
): Promise<number> {
  const db = copy.db;
  if (db === null) {
    return 0;
  }
  // Everything is read from the copy before the first send, since a swap may close it meanwhile
  const heartbeatAt = db.prepare<[], string>("SELECT heartbeat_at FROM copy_info").pluck().get()!;
  const members = db
    .prepare<[], MemberRow>("SELECT id, email, expires_on, reminders FROM members")
    .all()
    .map((row) => ({
      id: row.id,
      email: row.email,
      expiresOn: row.expires_on,
      reminders: row.reminders === 1,
    }));
  const due = dueReminders(members, manilaDate(new Date(heartbeatAt)), daysBefore);

  const claim = onlineDb.prepare(
    "INSERT OR IGNORE INTO reminder_sends (member_id, kind, expires_on, sent_at) VALUES (?, ?, ?, ?)",
  );
  const release = onlineDb.prepare(
    "DELETE FROM reminder_sends WHERE member_id = ? AND kind = ? AND expires_on = ?",
  );
  let sent = 0;
  for (const reminder of due) {
    // A newer copy arrived while sending: it may have renewed or erased someone, so the rest
    // wait for the next run, which reads it
    if (copy.db !== db) {
      break;
    }
    const key = [reminder.memberId, reminder.kind, reminder.expiresOn] as const;
    // Logged before sending, so another run started meanwhile skips it. A crash in between loses
    // that one reminder rather than sending it twice
    if (claim.run(...key, now.toISOString()).changes === 0) {
      continue;
    }
    try {
      await sender.send(reminderEmail(reminder));
      sent += 1;
    } catch (error) {
      release.run(...key);
      // The member's number only, never their address (KTD13)
      console.error(
        `The reminder for member no. ${String(reminder.memberId)} wasn't sent, and the next run tries again:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return sent;
}

/**
 * Deletes the send log of every member the new copy doesn't have. The gym PC leaves an erased
 * member out of every copy (R62, U8), so this runs at each swap (restore-latest.ts).
 */
export function forgetErasedMembers(onlineDb: Database.Database, copyDb: Database.Database): void {
  const kept = new Set(copyDb.prepare<[], number>("SELECT id FROM members").pluck().all());
  const logged = onlineDb
    .prepare<[], number>("SELECT DISTINCT member_id FROM reminder_sends")
    .pluck()
    .all();
  const forget = onlineDb.prepare("DELETE FROM reminder_sends WHERE member_id = ?");
  onlineDb.transaction(() => {
    for (const id of logged) {
      if (!kept.has(id)) {
        forget.run(id);
      }
    }
  })();
}
