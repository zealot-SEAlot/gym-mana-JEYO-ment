// The daily report (R21, R28, R44, R61, F5, U11): everything the owner needs to close one Manila
// day, put together from the section queries each track built (membership U7, walk-ins U9, sales
// U10, payments U6) plus the check-ins and the audit log. It reads the records each time and
// never a stored total, so a void, a correction, or a back-entry changes the day it belongs to
// on its own (R61). Here in the domain, like its sections, so the gym PC's publish job (KTD13)
// works out the same numbers. No names: they may live in the local-only file, so the server adds
// them by member id (U7 step 5).
import { and, asc, eq, gt, inArray } from "drizzle-orm";

import type { GymReader } from "../membership/ledgers.ts";
import { auditLog } from "../schema/audit.ts";
import { checkIns, rejections } from "../schema/checkins.ts";
import { renewals } from "../schema/memberships.ts";
import { sales } from "../schema/sales.ts";
import { dayPasses } from "../schema/walkins.ts";
import { possibleDoublePayments } from "./double-payments.ts";
import { membershipSection } from "./membership-section.ts";
import { paymentsOn } from "./payments-section.ts";
import { salesSection } from "./sales-section.ts";
import { walkInSection } from "./walkin-section.ts";

// The audit actions that change a day after the fact (KTD9). Normal entries have no audit row,
// and a desk override is a normal entry, so neither can mark a day (U11 step 3)
const LATE_CHANGES = ["back_entry", "void", "correct"] as const;

/**
 * The records typed in from the paper log for that day (R28, R46), not voided. Payments are left
 * out: each one pays for one of these, which is listed already.
 * ponytail: back-entered restocks aren't listed, since R46 names only check-ins, payments, and
 * sales; add stock_movements here if the owner wants them
 */
function afterOutage(gym: GymReader, manilaDate: string) {
  const tables = [
    ["check_in", checkIns],
    ["renewal", renewals],
    ["day_pass", dayPasses],
    ["sale", sales],
  ] as const;
  return tables
    .flatMap(([record, table]) =>
      gym
        .select({
          id: table.id,
          occurredAt: table.occurredAt,
          enteredAt: table.enteredAt,
          enteredByName: table.enteredByName,
        })
        .from(table)
        .where(
          and(
            eq(table.manilaDate, manilaDate),
            eq(table.entryMode, "after_outage"),
            eq(table.voided, false),
          ),
        )
        .all()
        .map((row) => ({ record, ...row })),
    )
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id - b.id);
}

/**
 * One Manila day's report. closingTime is the owner's closing time from settings, like "21:00"
 * (KTD18): a back-entry, void, or correction for this day recorded after it, or on a later day,
 * marks the day as changed after closing (R61, U11 step 3).
 */
export function dailyReport(gym: GymReader, manilaDate: string, closingTime: string) {
  const membership = membershipSection(gym, manilaDate);
  const walkIns = walkInSection(gym, manilaDate);
  const sold = salesSection(gym, manilaDate);
  // A voided payment counts nowhere (R41)
  const paid = paymentsOn(gym, manilaDate).filter((payment) => !payment.voided);
  const sum = (rows: readonly { amountCentavos: number }[]) =>
    rows.reduce((total, row) => total + row.amountCentavos, 0);
  const cash = paid.filter((payment) => payment.method === "cash");
  // Every method but cash is an e-wallet: GCash or Maya (R27)
  const eWallet = paid.filter((payment) => payment.method !== "cash");

  // Every visit that day that wasn't voided, with the rejection a desk override overrode (R58)
  const visits = gym
    .select({
      checkInId: checkIns.id,
      kind: checkIns.kind,
      source: checkIns.source,
      memberId: checkIns.memberId,
      dayPassId: checkIns.dayPassId,
      occurredAt: checkIns.occurredAt,
      entryMode: checkIns.entryMode,
      enteredByName: checkIns.enteredByName,
      overriddenReason: rejections.reason,
    })
    .from(checkIns)
    .leftJoin(rejections, eq(rejections.id, checkIns.overriddenRejectionId))
    .where(and(eq(checkIns.manilaDate, manilaDate), eq(checkIns.voided, false)))
    .orderBy(asc(checkIns.occurredAt), asc(checkIns.id))
    .all();

  // Manila is 8 hours ahead of UTC all year, with no daylight saving. Audit times are UTC text
  // from toISOString, which sorts like the moments it holds
  const closingAt = new Date(`${manilaDate}T${closingTime}:00+08:00`).toISOString();
  const forThisDay = eq(auditLog.recordManilaDate, manilaDate);
  const audit = {
    id: auditLog.id,
    tableName: auditLog.tableName,
    rowId: auditLog.rowId,
    action: auditLog.action,
    accountName: auditLog.accountName,
    actedAt: auditLog.actedAt,
    reason: auditLog.reason,
  };
  const lateChanges = gym
    .select(audit)
    .from(auditLog)
    .where(and(forThisDay, inArray(auditLog.action, LATE_CHANGES), gt(auditLog.actedAt, closingAt)))
    .orderBy(asc(auditLog.actedAt), asc(auditLog.id))
    .all();
  // Paper records the R48 window refused (U13), so none goes missing without the owner seeing it
  const refusedBackEntries = gym
    .select(audit)
    .from(auditLog)
    .where(and(forThisDay, eq(auditLog.action, "back_entry_refused")))
    .orderBy(asc(auditLog.actedAt), asc(auditLog.id))
    .all();

  return {
    manilaDate,
    closingTime,
    changedAfterClosing: lateChanges.length > 0,
    lateChanges,
    // What the drawer and the GCash and Maya history should hold (F5)
    takings: {
      cashCentavos: sum(cash),
      eWalletCentavos: sum(eWallet),
      totalCentavos: sum(paid),
    },
    // Carried-over dates are never income (R44): membershipSection counts only renewals
    income: {
      membershipCentavos: membership.incomeCentavos,
      dayPassCentavos: walkIns.incomeCentavos,
      salesCentavos: sold.totalCentavos,
    },
    renewals: membership.renewals,
    sales: sold.products,
    checkInCounts: {
      total: visits.length,
      members: visits.filter((visit) => visit.memberId !== null).length,
      walkIns: visits.filter((visit) => visit.dayPassId !== null).length,
      atDoor: visits.filter((visit) => visit.source === "door").length,
      // By name at the desk, typed in after an outage included
      atDesk: visits.filter((visit) => visit.source === "desk" && visit.kind === "scan_using")
        .length,
      // "Check in anyway": a member's second visit or a walk-in let back in (R16, R20)
      overrides: visits.filter((visit) => visit.kind === "override").length,
    },
    // Each desk check-in with the staff account and any rejection it overrode (R28)
    deskCheckIns: visits
      .filter((visit) => visit.source === "desk")
      .map(({ source: _source, ...visit }) => visit),
    walkIns: walkIns.dayPasses,
    // Each e-wallet payment with its reference and who took it, to match against the e-wallet
    // history (R28)
    eWalletPayments: eWallet,
    afterOutage: afterOutage(gym, manilaDate),
    refusedBackEntries,
    // Paper renewals for members who had already paid again in the system (U13): the owner checks
    // whether they really paid twice and voids one if not (U12)
    possibleDoublePayments: possibleDoublePayments(gym, manilaDate),
    // As that day showed them, not as today shows them (U11 step 1)
    expiringSoon: membership.expiringSoon,
    lowStock: sold.lowStock,
  };
}

/** The report as the server sends it, before the server adds names. */
export type DailyReport = ReturnType<typeof dailyReport>;
