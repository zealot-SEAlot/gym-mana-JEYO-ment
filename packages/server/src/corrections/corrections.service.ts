// The owner's corrections and voids (R41, R47, R61, U12). Nothing here changes a record itself:
// each void calls the void that the record's own service built (KTD19), which saves the change
// and its audit row in one transaction (KTD9). That audit row carries the record's own Manila
// date, so a void made after closing marks that day's report as changed on its own (U11, R61),
// and the report, the stock count, and every expiry are worked out again from the records (KTD8).
import {
  carriedOverExpiries,
  checkIns,
  dayPasses,
  payments,
  paymentsOn,
  products,
  renewals,
  saleLines,
  sales,
} from "@jeyos/domain";
import { asc, eq, inArray } from "drizzle-orm";

import type { SignedIn } from "../auth/sessions.ts";
import { voidCheckIn } from "../checkins/checkin.service.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { listMembers } from "../members/members.service.ts";
import { voidCarriedOverExpiry, voidRenewal } from "../membership/ledger.ts";
import { voidSale } from "../sales/sales.service.ts";
import { restockHistory, voidRestock } from "../stock/restock.service.ts";
import { voidDayPass } from "../walkins/daypass.service.ts";

type By = Pick<SignedIn, "accountId" | "displayName">;

/** What a void answers: done, done before, or nothing by that id. */
export type VoidResult = "voided" | "already_voided" | `${string}_not_found`;

/**
 * Voids a payment by voiding what it paid for: its renewal, day pass, or sale. A payment never
 * goes without what it paid for, so voiding a sale's payment ends with the same stock count and
 * report totals as voiding the sale (U12 step 2), and voiding a day pass's payment makes the pass
 * not valid at the door (R47).
 */
function voidPaymentAndWhatItPaid(
  gym: GymDatabase,
  paymentId: number,
  by: By,
  reason: string,
  now: Date,
): VoidResult {
  const payment = gym
    .select({ kind: payments.kind })
    .from(payments)
    .where(eq(payments.id, paymentId))
    .get();
  if (payment === undefined) {
    return "payment_not_found";
  }
  // Each payment is saved in one transaction with the one row it paid for (KTD19), and
  // payment_id is unique on each of the three tables, so exactly one row matches
  switch (payment.kind) {
    case "membership": {
      const renewal = gym
        .select({ id: renewals.id })
        .from(renewals)
        .where(eq(renewals.paymentId, paymentId))
        .get()!;
      return voidRenewal(gym, renewal.id, by, reason);
    }
    case "day_pass": {
      const pass = gym
        .select({ id: dayPasses.id })
        .from(dayPasses)
        .where(eq(dayPasses.paymentId, paymentId))
        .get()!;
      return voidDayPass(gym, pass.id, by, reason);
    }
    case "sale": {
      const sale = gym
        .select({ id: sales.id })
        .from(sales)
        .where(eq(sales.paymentId, paymentId))
        .get()!;
      return voidSale(gym, sale.id, by, reason, now);
    }
  }
}

/**
 * Each kind of record the owner can void, by the name in the route's address, with the void its
 * own service provides (KTD19). A renewal is voided through its payment, as AE11 describes.
 */
export const VOIDS = {
  "check-ins": voidCheckIn,
  payments: voidPaymentAndWhatItPaid,
  sales: voidSale,
  "day-passes": voidDayPass,
  restocks: voidRestock,
  "carried-over-expiries": voidCarriedOverExpiry,
} satisfies Record<
  string,
  (gym: GymDatabase, id: number, by: By, reason: string, now: Date) => VoidResult
>;

/** The name of each kind of record in the void route's address, like "sales". */
export type VoidableRecords = keyof typeof VOIDS;

/**
 * Every record of one Manila day the owner may correct or void, grouped by type (U12 step 5),
 * voided ones included so the owner sees what was already undone. Each row has the member's name
 * when it names a member (null for one erased since, R62) and the name of the account that
 * entered it, so the screen can search by member and staff account.
 * ponytail: reads every restock to keep that day's (restockHistory); a day filter in that query
 * if the gym ever has thousands of restocks
 */
export function correctionRecords(gym: GymDatabase, localOnly: LocalOnlyDatabase, day: string) {
  // Names from the file each member's backup answer points at (KTD13), as the daily report reads them
  const names = new Map(listMembers(gym, localOnly, day).map((member) => [member.id, member.name]));
  const nameOf = (memberId: number | null) =>
    memberId === null ? null : (names.get(memberId) ?? null);

  // The member each renewal's payment paid for
  const renewedMember = new Map(
    gym
      .select({ paymentId: renewals.paymentId, memberId: renewals.memberId })
      .from(renewals)
      .where(eq(renewals.manilaDate, day))
      .all()
      .map((renewal) => [renewal.paymentId, renewal.memberId]),
  );
  const dayPayments = paymentsOn(gym, day).map((payment) => {
    const memberId = renewedMember.get(payment.id) ?? null;
    return { ...payment, memberId, name: nameOf(memberId) };
  });
  const amountOf = new Map(dayPayments.map((payment) => [payment.id, payment]));

  const daySales = gym
    .select({
      id: sales.id,
      paymentId: sales.paymentId,
      occurredAt: sales.occurredAt,
      entryMode: sales.entryMode,
      voided: sales.voided,
      enteredByName: sales.enteredByName,
    })
    .from(sales)
    .where(eq(sales.manilaDate, day))
    .orderBy(asc(sales.occurredAt), asc(sales.id))
    .all();
  const lines =
    daySales.length === 0
      ? []
      : gym
          .select({
            saleId: saleLines.saleId,
            name: products.name,
            quantity: saleLines.quantity,
            memberId: saleLines.memberId,
          })
          .from(saleLines)
          .innerJoin(products, eq(products.id, saleLines.productId))
          .where(
            inArray(
              saleLines.saleId,
              daySales.map((sale) => sale.id),
            ),
          )
          .orderBy(asc(saleLines.id))
          .all();

  const checkInRows = gym
    .select({
      id: checkIns.id,
      kind: checkIns.kind,
      source: checkIns.source,
      memberId: checkIns.memberId,
      dayPassId: checkIns.dayPassId,
      occurredAt: checkIns.occurredAt,
      entryMode: checkIns.entryMode,
      voided: checkIns.voided,
      // Empty for a door check-in, which the door tablet saves with no account (R18)
      enteredByName: checkIns.enteredByName,
    })
    .from(checkIns)
    .where(eq(checkIns.manilaDate, day))
    .orderBy(asc(checkIns.occurredAt), asc(checkIns.id))
    .all();

  const passRows = gym
    .select({
      id: dayPasses.id,
      paymentId: dayPasses.paymentId,
      occurredAt: dayPasses.occurredAt,
      entryMode: dayPasses.entryMode,
      voided: dayPasses.voided,
      enteredByName: dayPasses.enteredByName,
    })
    .from(dayPasses)
    .where(eq(dayPasses.manilaDate, day))
    .orderBy(asc(dayPasses.occurredAt), asc(dayPasses.id))
    .all();

  const carriedOver = gym
    .select({
      id: carriedOverExpiries.id,
      memberId: carriedOverExpiries.memberId,
      expiresOn: carriedOverExpiries.expiresOn,
      occurredAt: carriedOverExpiries.occurredAt,
      voided: carriedOverExpiries.voided,
      enteredByName: carriedOverExpiries.enteredByName,
    })
    .from(carriedOverExpiries)
    .where(eq(carriedOverExpiries.manilaDate, day))
    .orderBy(asc(carriedOverExpiries.occurredAt), asc(carriedOverExpiries.id))
    .all();

  return {
    manilaDate: day,
    payments: dayPayments,
    sales: daySales.map((sale) => {
      const own = lines.filter((line) => line.saleId === sale.id);
      // A coaching line names its member (R24)
      const memberId = own.find((line) => line.memberId !== null)?.memberId ?? null;
      return {
        ...sale,
        // Every sale has its payment on the same day: both take the sale's entry context
        totalCentavos: amountOf.get(sale.paymentId)!.amountCentavos,
        items: own.map((line) => `${line.name} × ${String(line.quantity)}`).join(", "),
        memberId,
        name: nameOf(memberId),
      };
    }),
    checkIns: checkInRows.map((row) => ({ ...row, name: nameOf(row.memberId) })),
    dayPasses: passRows.map((pass) => ({
      ...pass,
      amountCentavos: amountOf.get(pass.paymentId)!.amountCentavos,
    })),
    restocks: restockHistory(gym)
      .filter((restock) => restock.manilaDate === day)
      .reverse(),
    carriedOverExpiries: carriedOver.map((entry) => ({ ...entry, name: nameOf(entry.memberId) })),
  };
}
