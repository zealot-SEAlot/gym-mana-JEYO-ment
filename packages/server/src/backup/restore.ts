// After a restore onto a replacement PC (U16 step 4, ops/BACKUP-RESTORE.md). The bucket never held
// the local-only file, so members who declined the online backup come back with no name, contact
// details, or photo (KTD13). The app can't open a member with no details row, so each gets a
// placeholder the desk can find and fix.
import { consents, memberDetails, members } from "@jeyos/domain";
import { asc, eq } from "drizzle-orm";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";

// Search for this on the Members screen to find everyone whose details need typing again
export const REENTER_NAME = "Re-enter name";

/**
 * Gives each member whose newest backup answer is "no" and who has no row in the local-only file
 * a placeholder row: the name above and no phone, email, or photo. Erased members are skipped.
 * Returns how many it added. Running it again adds none.
 */
export function markDetailsToReenter(gym: GymDatabase, localOnly: LocalOnlyDatabase): number {
  // Oldest answer first, so the newest one is the last set (R8)
  const backup = new Map<number, boolean>();
  for (const { memberId, onlineBackup } of gym
    .select({ memberId: consents.memberId, onlineBackup: consents.onlineBackup })
    .from(consents)
    .innerJoin(members, eq(members.id, consents.memberId))
    .where(eq(members.erased, false))
    .orderBy(asc(consents.id))
    .all()) {
    backup.set(memberId, onlineBackup);
  }
  const have = new Set(
    localOnly
      .select({ memberId: memberDetails.memberId })
      .from(memberDetails)
      .all()
      .map(({ memberId }) => memberId),
  );
  const missing = [...backup]
    .filter(([memberId, onlineBackup]) => !onlineBackup && !have.has(memberId))
    .map(([memberId]) => memberId);
  for (const memberId of missing) {
    localOnly.insert(memberDetails).values({ memberId, name: REENTER_NAME }).run();
  }
  return missing.length;
}
