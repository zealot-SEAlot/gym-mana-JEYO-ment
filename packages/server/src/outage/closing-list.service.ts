// The printed member list for a power cut (R45, U13 plan step 1). At the owner's closing time
// (U11's closingTime setting in reports.service.ts) the desk is asked to print it, and staff check
// members in by name from it while the power is out.
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { listMembers } from "../members/members.service.ts";

/**
 * The members who may go in on a Manila day, with their expiry, by name: active and expiring
 * soon, not expired. listMembers already leaves out erased members (R62). Each row carries its
 * expiry date, so staff see who stops being active before the list is printed again.
 */
export function closingList(gym: GymDatabase, localOnly: LocalOnlyDatabase, manilaDay: string) {
  return listMembers(gym, localOnly, manilaDay).filter((member) => member.status !== "expired");
}
