// The printed member list for a power cut (R45, U13 plan step 1). At the owner's closing time the
// desk is asked to print it, and staff check members in by name from it while the power is out.
import { closingTimeSchema } from "@jeyos/shared";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { listMembers } from "../members/members.service.ts";
import { registerSetting } from "../settings/settings.ts";

// The owner's closing time (KTD18) as HH:mm on a Manila clock. U11's report reads the same
// setting for its changed-after-closing marker
export const closingTime = registerSetting(
  "outage.closingTime",
  closingTimeSchema.shape.closingTime,
  "21:00",
);

/**
 * The members who may go in on a Manila day, with their expiry, by name: active and expiring
 * soon, not expired. listMembers already leaves out erased members (R62). Each row carries its
 * expiry date, so staff see who stops being active before the list is printed again.
 */
export function closingList(gym: GymDatabase, localOnly: LocalOnlyDatabase, manilaDay: string) {
  return listMembers(gym, localOnly, manilaDay).filter((member) => member.status !== "expired");
}
