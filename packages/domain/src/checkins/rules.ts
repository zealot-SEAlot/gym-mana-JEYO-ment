// The check-in rules (R15, R16, R17, R57, KTD8, KTD10), as the scan diagram in the plan draws
// them. Pure functions: the server looks the member up, asks these, and saves the answer in one
// transaction. dayPassRefusal is the day-pass branch (U9).
import { isActiveOn } from "../membership/expiry.ts";
import type { CHECK_IN_KINDS } from "../schema/checkins.ts";

/** What a check-in needs to know about the member on the day it is for. */
export interface MemberOnDay {
  // The last active day from the expiry replay, or null for a member never made active
  expiresOn: string | null;
  // Whether a non-voided scan-using check-in already exists for the member on that day
  usedToday: boolean;
}

/**
 * Why a check-in of this kind is refused, or null to accept it. day is the Manila date of the
 * check-in. scan_using is a door scan, the desk's first check-in of the day, or a back-entry; an
 * override is the desk letting in a member whose scan is used (R16). Being expired comes first,
 * as in the scan diagram, so an expired member hears "renew at the desk" even on a second visit.
 *
 * The database has the last word on "used today" (check_ins_member_once_per_day): when the door
 * and the desk try at the same moment, the second one saved finds the scan used (AE15).
 */
export function checkInRefusal(
  member: MemberOnDay,
  day: string,
  kind: (typeof CHECK_IN_KINDS)[number],
): "expired" | "already_used_today" | null {
  if (!isActiveOn(member.expiresOn, day)) {
    return "expired";
  }
  if (kind === "scan_using" && member.usedToday) {
    return "already_used_today";
  }
  return null;
}

/** What a check-in needs to know about a day pass (R20). */
export interface PassOnDay {
  // The one Manila day the pass is good for: the day it was bought
  validOn: string;
  // The pass or its payment was voided, which makes the pass invalid (R47)
  voided: boolean;
  // Whether a non-voided door entry already exists for the pass
  usedAtDoor: boolean;
}

/**
 * Why a day-pass check-in is refused, or null to accept it (R20, AE5), the "day pass" branch of
 * the scan diagram. scan_using is the door's one entry; an override is the desk letting the
 * holder back in later that same day, which doesn't use the door entry (KTD8). Any day but the
 * one it was bought on, or a voided pass, is "pass not valid" at the door and the desk alike.
 *
 * The database has the last word on "used" (check_ins_pass_once), as for members.
 */
export function dayPassRefusal(
  pass: PassOnDay,
  day: string,
  kind: (typeof CHECK_IN_KINDS)[number],
): "pass_not_valid" | null {
  if (pass.voided || pass.validOn !== day) {
    return "pass_not_valid";
  }
  if (kind === "scan_using" && pass.usedAtDoor) {
    return "pass_not_valid";
  }
  return null;
}

// A member code is 32 upper-case hex characters (server/src/members/codes.ts). A day-pass token
// has the same form (U9), so this reads both, and the scan looks it up as either
const MEMBER_CODE = /^[0-9A-F]{32}$/;

/**
 * The member code in a scanned value, or null when it can't be one. Spaces and line ends around
 * it are dropped, and lower case is read as upper case, since a keyboard-style scanner (KTD4) may
 * add an Enter or change case.
 */
export function memberCodeFrom(scanned: string): string | null {
  const code = scanned.trim().toUpperCase();
  return MEMBER_CODE.test(code) ? code : null;
}

// Letters, digits, spaces, and punctuation: what a QR code from a card or a phone screen holds.
// Anything else, like a control character, is stored as nothing
const PLAIN_TEXT = /^[\x20-\x7E]+$/;

/**
 * What a rejection stores of the scan (R58, KTD10): its first 12 characters, too few to be a
 * working code, or null when the value fails the plain-text check. HTML stays as typed
 * characters; screens show it only as text, never as a page element.
 */
export function shortenedScan(scanned: string): string | null {
  const value = scanned.trim();
  return PLAIN_TEXT.test(value) ? value.slice(0, 12) : null;
}
