// The owner's erasure of a former member on request (R62, KTD9, U8). Their name, contact details,
// photo, and code are removed, and the personal values in the audit log are blanked. The members
// row stays as an anonymous placeholder, so their payments, renewals, and check-ins stay in every
// report with the same totals. Lists and searches leave erased members out (members.service.ts).
import {
  auditPersonalValues,
  localAuditPersonalValues,
  memberDetails,
  memberLogins,
  members,
  oneTimeCodes,
  rejections,
} from "@jeyos/domain";
import { manilaDate } from "@jeyos/shared";
import { and, eq } from "drizzle-orm";

import { inErasureTransaction, writeAudit } from "../audit/audit-log.ts";
import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { deleteMemberPhotos } from "./photos.ts";

/**
 * Erases the member in one gym transaction. The audit row keeps who erased them, when, and why.
 * Both database files are opened with secure_delete (db/client.ts), so the deleted values are
 * overwritten in the file instead of left readable in free space (KTD2).
 *
 * The local-only row and the photo files go last, inside the transaction: if either fails, the gym
 * changes roll back and the owner tries again. If the gym save itself fails after them, the member
 * is left with no details, so lists and searches already skip them, and the retry finishes it.
 * Nothing is queued for the online copies: U16's photo upload deletes bucket photos whose file is
 * gone, and each published copy (U17) is built from scratch without erased members.
 */
export function eraseMember(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  photosDir: string,
  id: number,
  reason: string,
  by: Pick<SignedIn, "accountId" | "displayName">,
  now: Date,
): "erased" | "member_not_found" {
  // The trigger on audit_personal_values allows a redaction only inside this transaction (KTD9)
  return inErasureTransaction(gym.$client, () => {
    // The code goes with the erased mark; the database requires both together
    const erased = gym
      .update(members)
      .set({ erased: true, code: null })
      .where(and(eq(members.id, id), eq(members.erased, false)))
      .returning({ id: members.id })
      .get();
    if (erased === undefined) {
      return "member_not_found";
    }
    gym
      .update(auditPersonalValues)
      .set({ before: null, after: null, redacted: true })
      .where(and(eq(auditPersonalValues.memberId, id), eq(auditPersonalValues.redacted, false)))
      .run();
    // The start of their code, from a scan the door refused while it was still theirs
    gym.update(rejections).set({ scannedValue: null }).where(eq(rejections.memberId, id)).run();
    gym.delete(memberDetails).where(eq(memberDetails.memberId, id)).run();
    // Their online login and any desk code for it (U18): the next copy has no password for them
    gym.delete(memberLogins).where(eq(memberLogins.memberId, id)).run();
    gym.delete(oneTimeCodes).where(eq(oneTimeCodes.memberId, id)).run();
    writeAudit(gym, {
      tableName: "members",
      rowId: id,
      action: "erase",
      account: { id: by.accountId, displayName: by.displayName },
      recordManilaDate: manilaDate(now),
      reason,
    });
    // Both files: a copy an interrupted save or move left behind is in the local-only file, and a
    // member who declined the backup has their audit values there (KTD13). One transaction of
    // that file, flagged the same way, since its audit table has the same triggers
    inErasureTransaction(localOnly.$client, () => {
      localOnly.delete(memberDetails).where(eq(memberDetails.memberId, id)).run();
      localOnly
        .update(localAuditPersonalValues)
        .set({ before: null, after: null, redacted: true })
        .where(
          and(
            eq(localAuditPersonalValues.memberId, id),
            eq(localAuditPersonalValues.redacted, false),
          ),
        )
        .run();
    });
    deleteMemberPhotos(photosDir, id);
    return "erased";
  });
}
