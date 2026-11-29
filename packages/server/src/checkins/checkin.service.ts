// Check-ins at the door and the desk (R14 to R18, R57, KTD8, U5). Each one is decided by the
// domain rules (checkInRefusal) and saved in one transaction, as the scan diagram in the plan
// shows, so the door, the desk, and the database always agree. A scan is a member code or a
// walk-in's day pass (U9); the desk lets a pass holder back in through overrideRejection.
// checkInAtDesk also takes U13's after-outage entries, and voidCheckIn is for U12 (KTD19).
import { readFile } from "node:fs/promises";

import {
  checkIns,
  checkInRefusal,
  dayPassRefusal,
  devices,
  doorEvents,
  memberCodeFrom,
  members,
  rejections,
} from "@jeyos/domain";
import type { MemberOnDay } from "@jeyos/domain";
import { manilaDate } from "@jeyos/shared";
import type { RejectionReason, ScanResult } from "@jeyos/shared";
import Database from "better-sqlite3";
import { and, eq } from "drizzle-orm";

import { writeAudit } from "../audit/audit-log.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { expiryOf } from "../membership/ledger.ts";
import { findDetails } from "../members/members.service.ts";
import { memberPhotoPath } from "../members/photos.ts";
import { auditAfterOutageEntry, entryColumns, normalEntry } from "../payments/entry-context.ts";
import type { EntryAccount, EntryContext } from "../payments/entry-context.ts";
import { dayPassIdOf, passOnDay } from "../walkins/daypass.service.ts";
import { storeRejection } from "./rejections.ts";

// Whether the member exists and wasn't erased (R62)
function memberExists(gym: GymDatabase, memberId: number): boolean {
  return (
    gym
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.id, memberId), eq(members.erased, false)))
      .get() !== undefined
  );
}

// What the rules need to know about the member on one Manila day
function memberOnDay(gym: GymDatabase, memberId: number, day: string): MemberOnDay {
  const used = gym
    .select({ id: checkIns.id })
    .from(checkIns)
    .where(
      and(
        eq(checkIns.memberId, memberId),
        eq(checkIns.manilaDate, day),
        eq(checkIns.kind, "scan_using"),
        eq(checkIns.voided, false),
      ),
    )
    .get();
  return { expiresOn: expiryOf(gym, memberId), usedToday: used !== undefined };
}

/** What the scan route needs: the door's answer, and the door event for the desk feed. */
export interface Scanned {
  doorEventId: number;
  memberId: number | null;
  result: ScanResult;
}

/**
 * Resolves one scan from the paired door tablet (R14, R15, R17, R53). Accepted or refused, the
 * scan gets the next door-event ID, and the tablet's last scan time and address are recorded for
 * the owner's device list (KTD5). A refused scan is stored (R58). The answer holds only the name,
 * the photo, and the result, never the member ID or contact details (R14).
 */
export async function scanAtDoor(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  photosDir: string,
  scan: { deviceId: number; scannedValue: string; address: string | null },
  now: Date,
): Promise<Scanned> {
  const today = manilaDate(now);
  const code = memberCodeFrom(scan.scannedValue);

  const { doorEventId, memberId, reason } = gym.transaction(() => {
    gym
      .update(devices)
      .set({ lastScanAt: now.toISOString(), lastScanAddress: scan.address })
      .where(eq(devices.id, scan.deviceId))
      .run();
    const doorEventId = gym.insert(doorEvents).values({}).returning().get().id;
    // A replaced or erased member's old code matches nothing, so it is an invalid code (R9, R53)
    const member =
      code === null
        ? undefined
        : gym
            .select({ id: members.id })
            .from(members)
            .where(and(eq(members.code, code), eq(members.erased, false)))
            .get();
    const memberId = member?.id ?? null;
    // "Member code or day pass?" in the scan diagram: a code no member has may be a walk-in's
    // pass, which has the same form (U9)
    const dayPassId = memberId === null && code !== null ? dayPassIdOf(gym, code) : null;
    const reason: RejectionReason | null =
      memberId !== null
        ? checkInRefusal(memberOnDay(gym, memberId, today), today, "scan_using")
        : dayPassId !== null
          ? dayPassRefusal(passOnDay(gym, dayPassId), today, "scan_using")
          : "invalid_code";
    if (reason === null) {
      gym
        .insert(checkIns)
        .values({
          occurredAt: now.toISOString(),
          enteredAt: now.toISOString(),
          manilaDate: today,
          entryMode: "normal",
          // The door tablet has no account, so a door check-in names nobody (R18)
          enteredByAccountId: null,
          enteredByName: null,
          kind: "scan_using",
          source: "door",
          // One of the two: the pass's one door entry is check_ins_pass_once (KTD8)
          memberId,
          dayPassId,
          doorEventId,
        })
        .run();
    } else {
      storeRejection(
        gym,
        { doorEventId, reason, scannedValue: scan.scannedValue, memberId, dayPassId },
        now,
      );
    }
    return { doorEventId, memberId, reason };
  });

  // Read after saving: the name and photo don't change the answer, only what the door shows (AE2)
  const details = memberId === null ? null : findDetails(gym, localOnly, memberId);
  const photoPath = memberId === null ? null : memberPhotoPath(gym, localOnly, photosDir, memberId);
  return {
    doorEventId,
    memberId,
    result: {
      accepted: reason === null,
      reason,
      name: details?.details.name ?? null,
      photo: photoPath === null ? null : await photoAsDataUrl(photoPath),
    },
  };
}

// The photo inside the scan's answer, so the door never needs a photo route of its own (R42).
// A missing file, after a power cut between saving the row and the file (photos.ts), is no photo
async function photoAsDataUrl(path: string): Promise<string | null> {
  try {
    return `data:image/jpeg;base64,${(await readFile(path)).toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Staff check a member in at the desk (R16, R18), as it happens or, from U13's outage screen,
 * typed in later from the paper log (R46, AE10). Either way it uses up the scan of the day it
 * happened (KTD8), so a later door scan that day is refused as already used today. The entry
 * context (KTD19) checks the R48 window and gives the record its time and Manila date; a refused
 * one throws EntryRefusedError. A member whose scan is used goes to the door's rejection and its
 * "Check in anyway" (overrideRejection), so every override points at a stored rejection (KTD8).
 */
export function checkInAtDesk(
  gym: GymDatabase,
  memberId: number,
  context: EntryContext,
): "checked_in" | "member_not_found" | "expired" | "already_used_today" {
  if (!memberExists(gym, memberId)) {
    return "member_not_found";
  }
  // Asking and saving in one transaction: nothing else runs in between, so a door scan at the
  // same moment finds the scan used (AE15). check_ins_member_once_per_day backs this up
  return gym.transaction(() => {
    const columns = entryColumns(context);
    // The rules ask about the day it happened: was the member active then, and had they already
    // used that day's scan. For a paper entry that can be yesterday
    const day = columns.manilaDate;
    const refusal = checkInRefusal(memberOnDay(gym, memberId, day), day, "scan_using");
    if (refusal !== null) {
      return refusal;
    }
    const { id } = gym
      .insert(checkIns)
      .values({ ...columns, kind: "scan_using", source: "desk", memberId })
      .returning({ id: checkIns.id })
      .get();
    // After-outage entries are audited (KTD9); one typed in as it happens isn't
    auditAfterOutageEntry(gym, context, {
      tableName: "check_ins",
      rowId: id,
      after: { memberId, occurredAt: columns.occurredAt },
    });
    return "checked_in";
  });
}

/**
 * Staff let in someone the door refused (R16, R20): a member whose scan is already used today
 * (AE1), or a walk-in coming back later on the day pass the door already took once. Either way an
 * override linked to that rejection, so the daily report shows who let them in and why (R28). It
 * doesn't use up the member's scan or the pass's one door entry (KTD8), and it is audited (KTD9).
 * A member must still be active, and a pass must be for today and not voided, so a pass is never
 * let in on the next day. A rejection is overridden at most once
 * (check_ins_one_override_per_rejection).
 */
export function overrideRejection(
  gym: GymDatabase,
  rejectionId: number,
  by: EntryAccount,
  now: Date,
):
  | "checked_in"
  | "rejection_not_found"
  | "not_overridable"
  | "expired"
  | "pass_not_valid"
  | "already_overridden" {
  const rejection = gym.select().from(rejections).where(eq(rejections.id, rejectionId)).get();
  if (rejection === undefined) {
    return "rejection_not_found";
  }
  const today = manilaDate(now);
  const { memberId, dayPassId } = rejection;
  // Only a second visit today: an expired member renews first, and an unknown code is nobody.
  // Every pass rejection names its pass (rejections_reason_matches_scan)
  const memberSecondVisit =
    rejection.reason === "already_used_today" && memberId !== null && memberExists(gym, memberId);
  const passSecondVisit = rejection.reason === "pass_not_valid";
  if (rejection.manilaDate !== today || !(memberSecondVisit || passSecondVisit)) {
    return "not_overridable";
  }
  try {
    return gym.transaction(() => {
      // An override never asks whether the scan or the pass's door entry is used, so what is
      // left to refuse is an expired member, or a pass bought on another day or voided
      if (memberId !== null) {
        if (checkInRefusal(memberOnDay(gym, memberId, today), today, "override") === "expired") {
          return "expired";
        }
      } else if (dayPassRefusal(passOnDay(gym, dayPassId!), today, "override") !== null) {
        return "pass_not_valid";
      }
      const columns = entryColumns(normalEntry(by, now));
      const { id } = gym
        .insert(checkIns)
        .values({
          ...columns,
          kind: "override",
          source: "desk",
          // One of the two, as the rejection had
          memberId,
          dayPassId,
          overriddenRejectionId: rejectionId,
        })
        .returning({ id: checkIns.id })
        .get();
      writeAudit(gym, {
        tableName: "check_ins",
        rowId: id,
        action: "override",
        account: { id: by.accountId, displayName: by.displayName },
        recordManilaDate: columns.manilaDate,
        after: { memberId, dayPassId, overriddenRejectionId: rejectionId },
      });
      return "checked_in";
    });
  } catch (error) {
    // check_ins_one_override_per_rejection: this rejection already let someone in. Nothing is
    // asked before saving here, so the database alone decides, even for two desks at once
    if (error instanceof Database.SqliteError && error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return "already_overridden";
    }
    throw error;
  }
}

/**
 * Voids a check-in, for U12's corrections screen to call (R41, KTD19), like voidPayment. The row
 * stays, marked voided, with an audit row saying who and why (KTD9). Voiding a scan-using
 * check-in frees the day's scan, and an override that day stays on record (KTD8).
 */
export function voidCheckIn(
  gym: GymDatabase,
  checkInId: number,
  by: Pick<EntryAccount, "accountId" | "displayName">,
  reason: string,
): "voided" | "check_in_not_found" | "already_voided" {
  return gym.transaction(() => {
    const checkIn = gym
      .select({ manilaDate: checkIns.manilaDate })
      .from(checkIns)
      .where(eq(checkIns.id, checkInId))
      .get();
    if (checkIn === undefined) {
      return "check_in_not_found";
    }
    // Changes the row only if it isn't voided yet, so two voids at once void it once
    const { changes } = gym
      .update(checkIns)
      .set({ voided: true })
      .where(and(eq(checkIns.id, checkInId), eq(checkIns.voided, false)))
      .run();
    if (changes === 0) {
      return "already_voided";
    }
    writeAudit(gym, {
      tableName: "check_ins",
      rowId: checkInId,
      action: "void",
      account: { id: by.accountId, displayName: by.displayName },
      recordManilaDate: checkIn.manilaDate,
      reason,
      before: { voided: false },
      after: { voided: true },
    });
    return "voided";
  });
}
