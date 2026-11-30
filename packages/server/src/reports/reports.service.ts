// The daily report on the gym PC (R28, U11). The domain puts the numbers together
// (packages/domain/src/reports/daily-report.ts); this adds the owner's closing time and each
// member's name, which may live in the local-only file the domain never reads (KTD13).
import { dailyReport } from "@jeyos/domain";
import { z } from "zod";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { listMembers } from "../members/members.service.ts";
import { readSetting, registerSetting } from "../settings/settings.ts";

// The gym's closing time in Manila, as 24-hour "HH:MM" (R45, KTD18). A back-entry, void, or
// correction recorded after it marks that day's report as changed after closing (R61). U13's
// closing list prints at the same time, so it reads this setting too
export const closingTime = registerSetting(
  "reports.closingTime",
  z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  "21:00",
);

/**
 * One Manila day's report with names. A member erased since (R62) has no name, so the screen
 * says so; their payments and visits still count, so old totals don't change (U8).
 */
export function dailyReportWithNames(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  manilaDate: string,
) {
  const report = dailyReport(gym, manilaDate, readSetting(gym, closingTime));
  // Everyone registered by that day, each name from the file their backup answer points at
  const names = new Map(
    listMembers(gym, localOnly, manilaDate).map((member) => [member.id, member.name]),
  );
  const nameOf = (memberId: number | null) =>
    memberId === null ? null : (names.get(memberId) ?? null);
  return {
    ...report,
    renewals: report.renewals.map((row) => ({ ...row, name: nameOf(row.memberId) })),
    deskCheckIns: report.deskCheckIns.map((row) => ({ ...row, name: nameOf(row.memberId) })),
    expiringSoon: report.expiringSoon.map((row) => ({ ...row, name: nameOf(row.memberId) })),
    possibleDoublePayments: report.possibleDoublePayments.map((row) => ({
      ...row,
      name: nameOf(row.memberId),
    })),
  };
}
