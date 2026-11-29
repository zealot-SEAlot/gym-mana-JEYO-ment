// Members expiring soon, 7 days or fewer left, soonest first (R12, U7), so the desk can remind
// them before the door turns them away. The server works out each status for today.
import { EXPIRING_SOON_DAYS } from "@jeyos/shared";

import { MemberRows, useMembers } from "./MemberList.tsx";

export function ExpiringSoon() {
  const { members, error } = useMembers();
  // YYYY-MM-DD text sorts like the days it holds; an expiring member always has an expiry
  const soon = (members ?? [])
    .filter((member) => member.status === "expiring_soon")
    .sort((a, b) => (a.expiresOn ?? "").localeCompare(b.expiresOn ?? ""));

  return (
    <>
      <h1>Expiring soon</h1>
      <p>Members with {EXPIRING_SOON_DAYS} days or fewer left.</p>
      {error !== null && <p role="alert">{error}</p>}
      {members === null && error === null && <p>Loading…</p>}
      {members !== null && soon.length === 0 && <p>Nobody is expiring soon.</p>}
      <MemberRows members={soon} />
    </>
  );
}
