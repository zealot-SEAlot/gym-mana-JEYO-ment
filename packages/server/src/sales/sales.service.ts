// Sales at the desk (R22 to R25, F4, U10). A sale is its lines and add-ons with the prices they
// were sold at, its one payment (U6), and the stock its shelf items took, saved in one transaction
// so none of them can exist without the others (KTD19). Shake ingredients such as protein powder,
// bananas, and eggs have no stock count, so a shake takes nothing from stock (R25).
import {
  addOns,
  members,
  products,
  saleLineAddOns,
  saleLines,
  sales,
  stockMovements,
} from "@jeyos/domain";
import { lineTotalCentavos, stockWarning } from "@jeyos/shared";
import type { Sale, SaleLine } from "@jeyos/shared";
import { and, eq, inArray } from "drizzle-orm";

import { writeAudit } from "../audit/audit-log.ts";
import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { auditAfterOutageEntry, entryColumns } from "../payments/entry-context.ts";
import type { EntryContext } from "../payments/entry-context.ts";
import { recordPayment, voidPayment } from "../payments/payments.service.ts";
import { moveStock, voidMovement } from "../stock/stock-movements.ts";

// A line with its product and add-ons looked up, and the prices to copy onto the sale (R24)
function priced(gym: GymDatabase, line: SaleLine) {
  const product = gym.select().from(products).where(eq(products.id, line.productId)).get();
  // Retired items left the sale screen; a screen left open since then may still send one
  if (product === undefined || product.retired) {
    throw new HttpError(422, "product_unavailable");
  }
  if (line.addOnIds.length > 0 && !product.takesAddOns) {
    throw new HttpError(422, "add_ons_not_allowed");
  }
  const chosen =
    line.addOnIds.length === 0
      ? []
      : gym
          .select({ id: addOns.id, priceCentavos: addOns.priceCentavos })
          .from(addOns)
          .where(and(inArray(addOns.id, line.addOnIds), eq(addOns.retired, false)))
          .all();
  if (chosen.length !== line.addOnIds.length) {
    throw new HttpError(422, "add_on_unavailable");
  }
  // A coaching line names the member it is for, so their online view lists it (R24, R43)
  let memberId: number | null = null;
  if (product.needsMember) {
    if (line.memberId === null) {
      throw new HttpError(422, "member_required");
    }
    const member = gym
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.id, line.memberId), eq(members.erased, false)))
      .get();
    if (member === undefined) {
      throw new HttpError(422, "member_not_found");
    }
    memberId = member.id;
  }
  const totalCentavos = lineTotalCentavos({
    quantity: line.quantity,
    unitPriceCentavos: product.priceCentavos,
    addOnPricesCentavos: chosen.map((addOn) => addOn.priceCentavos),
  });
  return { line, product, chosen, memberId, totalCentavos };
}

/** A shelf item's count after a sale, with the warning the screen shows (R23, AE6). */
export interface StockLevel {
  productId: number;
  name: string;
  stockCount: number;
  warning: "out_of_stock" | "low_stock" | null;
}

/**
 * Records a sale and returns its id, its total, and the new count of each shelf item on it. Normal
 * sales come from the desk; a paper sale typed in after an outage passes an after-outage context,
 * which is the sale back-entry (KTD19, R46, U13). Runs in its own transaction, or inside the
 * caller's as a savepoint. Every refusal throws an HttpError and saves nothing:
 * - 422 product_unavailable, add_ons_not_allowed, add_on_unavailable, member_required, or
 *   member_not_found for a line that can't be sold as sent
 * - 422 sale_total_zero when every item is free: a payment can't be zero (U6), and a sale without
 *   a payment would leave the cash and the report out of step
 * - whatever recordPayment throws: the R48 window, or a reference already on file
 */
export function recordSale(
  gym: GymDatabase,
  context: EntryContext,
  sale: Sale,
): { saleId: number; paymentId: number; totalCentavos: number; stock: StockLevel[] } {
  return gym.transaction(() => {
    const lines = sale.lines.map((line) => priced(gym, line));
    const totalCentavos = lines.reduce((sum, line) => sum + line.totalCentavos, 0);
    if (totalCentavos === 0) {
      throw new HttpError(422, "sale_total_zero");
    }
    const paymentId = recordPayment(gym, context, {
      kind: "sale",
      amountCentavos: totalCentavos,
      method: sale.method,
      referenceNumber: sale.referenceNumber,
    });
    const { id: saleId } = gym
      .insert(sales)
      .values({ ...entryColumns(context), paymentId })
      .returning({ id: sales.id })
      .get();
    for (const { line, product, chosen, memberId } of lines) {
      const { id: saleLineId } = gym
        .insert(saleLines)
        .values({
          saleId,
          productId: product.id,
          quantity: line.quantity,
          unitPriceCentavos: product.priceCentavos,
          memberId,
        })
        .returning({ id: saleLines.id })
        .get();
      for (const addOn of chosen) {
        gym
          .insert(saleLineAddOns)
          .values({ saleLineId, addOnId: addOn.id, priceCentavos: addOn.priceCentavos })
          .run();
      }
      // A shelf item at zero still sells and goes below zero, so the next restock lands on the
      // right count (R23). Menu items have no stock
      if (product.kind === "sealed") {
        moveStock(gym, context, {
          kind: "sale",
          productId: product.id,
          quantityChange: -line.quantity,
          saleLineId,
        });
      }
    }
    auditAfterOutageEntry(gym, context, {
      tableName: "sales",
      rowId: saleId,
      after: { paymentId, totalCentavos },
    });

    const sealedIds = lines
      .filter(({ product }) => product.kind === "sealed")
      .map(({ product }) => product.id);
    const stock =
      sealedIds.length === 0
        ? []
        : gym
            .select({
              productId: products.id,
              name: products.name,
              stockCount: products.stockCount,
              lowStockLevel: products.lowStockLevel,
            })
            .from(products)
            .where(inArray(products.id, sealedIds))
            .all()
            .map(({ lowStockLevel, ...item }) => {
              // Sealed items always have both (products_sealed_or_menu)
              const stockCount = item.stockCount!;
              return { ...item, stockCount, warning: stockWarning(stockCount, lowStockLevel!) };
            });
    return { saleId, paymentId, totalCentavos, stock };
  });
}

/**
 * Voids a sale with its payment, and returns its shelf items to stock, all in one transaction
 * with an audit row naming who and why (KTD9, KTD19, R41). A sale already voided is left alone,
 * so voiding it twice returns its stock once. Only the owner may void; U12's route checks that.
 */
export function voidSale(
  gym: GymDatabase,
  saleId: number,
  by: Pick<SignedIn, "accountId" | "displayName">,
  reason: string,
  now: Date,
): "voided" | "already_voided" | "sale_not_found" {
  return gym.transaction(() => {
    const sale = gym
      .select({ paymentId: sales.paymentId, manilaDate: sales.manilaDate })
      .from(sales)
      .where(eq(sales.id, saleId))
      .get();
    if (sale === undefined) {
      return "sale_not_found";
    }
    // Changes the row only if it isn't voided yet, so two voids at once void it once
    const { changes } = gym
      .update(sales)
      .set({ voided: true })
      .where(and(eq(sales.id, saleId), eq(sales.voided, false)))
      .run();
    if (changes === 0) {
      return "already_voided";
    }
    voidPayment(gym, sale.paymentId, by, reason);
    const taken = gym
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .innerJoin(saleLines, eq(saleLines.id, stockMovements.saleLineId))
      .where(eq(saleLines.saleId, saleId))
      .all();
    for (const movement of taken) {
      voidMovement(gym, movement.id, by, now);
    }
    writeAudit(gym, {
      tableName: "sales",
      rowId: saleId,
      action: "void",
      account: { id: by.accountId, displayName: by.displayName },
      recordManilaDate: sale.manilaDate,
      reason,
      before: { voided: false },
      after: { voided: true },
    });
    return "voided";
  });
}
