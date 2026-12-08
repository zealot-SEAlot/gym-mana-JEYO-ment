import { describe, expect, it } from "vitest";

import { dueReminders } from "./schedule.ts";
import type { CopyMember } from "./schedule.ts";

// Ana's last active day is December 10, and the first reminder goes out three days before
const ana: CopyMember = {
  id: 1,
  email: "ana@example.test",
  expiresOn: "2026-12-10",
  reminders: true,
};
const due = (day: string, members: CopyMember[] = [ana]) => dueReminders(members, day, 3);

describe("dueReminders (R38, U19)", () => {
  it("is due before the last day from three days ahead, and expired from the day after it", () => {
    expect(due("2026-12-06")).toEqual([]);
    expect(due("2026-12-07")).toEqual([
      { memberId: 1, kind: "before", expiresOn: "2026-12-10", email: "ana@example.test" },
    ]);
    // Still "before" on the last day itself, which is an active day (R55)
    expect(due("2026-12-10")).toMatchObject([{ kind: "before" }]);
    expect(due("2026-12-11")).toMatchObject([{ kind: "expired" }]);
  });

  it("waits for a copy whose heartbeat is on or after the day a reminder comes due", () => {
    // A copy from December 6 says nothing about December 7, so the reminder waits for a newer one
    expect(due("2026-12-06")).toEqual([]);
    // The gym PC was off from December 9 to 12: its first copy after that sends the expired one,
    // and the "before" one, now out of date, never goes
    expect(due("2026-12-12")).toMatchObject([{ kind: "expired" }]);
  });

  it("gives a member whose renewal appears in the copy no reminder for the old date", () => {
    const renewed = { ...ana, expiresOn: "2027-01-10" };

    expect(due("2026-12-10", [renewed])).toEqual([]);
    expect(due("2026-12-11", [renewed])).toEqual([]);
    // Their new date gets its own reminder in time
    expect(due("2027-01-07", [renewed])).toMatchObject([
      { kind: "before", expiresOn: "2027-01-10" },
    ]);
  });

  it("sends an expired reminder only in its first week, so going live doesn't email every past member", () => {
    expect(due("2026-12-17")).toMatchObject([{ kind: "expired" }]);
    expect(due("2026-12-18")).toEqual([]);
  });

  it("gives nothing to a member without the reminders answer, without an email, or never active (R8)", () => {
    const members: CopyMember[] = [
      { ...ana, id: 2, reminders: false },
      { ...ana, id: 3, email: null },
      { ...ana, id: 4, expiresOn: null },
      { ...ana, id: 5 },
    ];

    expect(due("2026-12-07", members).map((reminder) => reminder.memberId)).toEqual([5]);
  });
});
