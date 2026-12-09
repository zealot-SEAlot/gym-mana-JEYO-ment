// Check-in requests from the door tablet and the desk (R14, R16, U5), shared so the screens and the
// server agree.
import { z } from "zod";

// Why the door refused a scan, one per "Reject" box in the scan diagram. Here rather than in the
// domain schema, which reads it from here, so the door and desk screens can name each reason
export const REJECTION_REASONS = [
  "invalid_code",
  "expired",
  "already_used_today",
  "pass_not_valid",
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

// What the door camera or a keyboard-style scanner read. Any text: a value that can't be a code is
// still a scan, refused and stored for the desk (R58). The cap only stops a huge body; a QR code
// holds at most about 3,000 characters
export const scanSchema = z.object({
  scannedValue: z.string().max(4000),
});

/** The door's answer to a scan (R14): no member ID and no contact details, only what the door shows. */
export interface ScanResult {
  accepted: boolean;
  // Null when accepted
  reason: RejectionReason | null;
  // Null when the code matched nobody
  name: string | null;
  // The member's photo as a data: URL, or null when none is on file (AE7)
  photo: string | null;
}

/**
 * One door scan as the desk feed shows it (R14, KTD10): an accepted check-in or a stored
 * rejection, numbered from the one door-event sequence. The desk is signed in, so unlike the
 * door's answer it carries the member ID, for the photo route and the override.
 */
export interface DoorEvent {
  // The door-event ID, also the feed's resume point
  id: number;
  // UTC text, like every stored time
  at: string;
  accepted: boolean;
  reason: RejectionReason | null;
  // Null for an unknown code and for a day pass
  memberId: number | null;
  name: string | null;
  // A walk-in's day pass rather than a member code, so the desk labels it (R20, U9)
  dayPass: boolean;
  hasPhoto: boolean;
  // A rejection's first 12 characters (KTD10), shown only as text. Null when accepted
  scannedValue: string | null;
  // The rejection to override, and whether someone already did. Null when accepted
  rejectionId: number | null;
  overridden: boolean;
}

// Staff picked a member from the name search and pressed "Check in" (R16)
export const deskCheckInSchema = z.object({
  memberId: z.number().int().positive(),
});

// Staff pressed "Check in anyway" on a rejection in the door feed (R16, R58): a member's second
// visit, or a walk-in coming back later on their day pass (R20, U9)
export const overrideSchema = z.object({
  rejectionId: z.number().int().positive(),
});
