// The owner's restocks and stock count corrections (R26, R63, U10). Both are stock movements
// (stock-movements.ts), so the count stays the sum of its movements. Only the owner records them;
// the routes check that (R4).
import { products, stockMovements } from "@jeyos/domain";
import { manilaDate, pesosToCentavos } from "@jeyos/shared";
import type { Restock, StockCorrection } from "@jeyos/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { writeAudit } from "../audit/audit-log.ts";
import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { HttpError } from "../http/errors.ts";
import { auditAfterOutageEntry, normalEntry } from "../payments/entry-context.ts";
import type { EntryAccount, EntryContext } from "../payments/entry-context.ts";
import { moveStock, voidMovement } from "./stock-movements.ts";

// A shelf item that is still sold. Menu items have no stock to restock or correct
function shelfItem(gym: GymDatabase, productId: number) {
  const product = gym.select().from(products).where(eq(products.id, productId)).get();
  if (product === undefined || product.retired) {
    throw new HttpError(422, "product_unavailable");
  }
  if (product.kind !== "sealed") {
    throw new HttpError(422, "not_a_shelf_item");
  }
  // Sealed items always have one (products_sealed_or_menu)
  return { ...product, stockCount: product.stockCount! };
}

/**
 * Records a restock and returns the item's new count. The amount paid is optional (R26). A paper
 * restock typed in after an outage passes an after-outage context (KTD19).
 */
export function recordRestock(
  gym: GymDatabase,
  context: EntryContext,
  form: Restock,
): { movementId: number; stockCount: number } {
  return gym.transaction(() => {
    const product = shelfItem(gym, form.productId);
    const movement = {
      kind: "restock" as const,
      productId: product.id,
      quantityChange: form.quantity,
      amountPaidCentavos: form.amountPaid === null ? null : pesosToCentavos(form.amountPaid),
    };
    const movementId = moveStock(gym, context, movement);
    auditAfterOutageEntry(gym, context, {
      tableName: "stock_movements",
      rowId: movementId,
      after: movement,
    });
    return { movementId, stockCount: product.stockCount + form.quantity };
  });
}

/**
 * Voids a restock entered by mistake: the count goes down by its quantity, with an audit row
 * naming who and why (KTD9, KTD19). A restock already voided is left alone. Only the owner may
 * void; U12's route checks that.
 */
export function voidRestock(
  gym: GymDatabase,
  movementId: number,
  by: Pick<SignedIn, "accountId" | "displayName">,
  reason: string,
  now: Date,
): "voided" | "already_voided" | "restock_not_found" {
  return gym.transaction(() => {
    const restock = gym
      .select({
        manilaDate: stockMovements.manilaDate,
        quantityChange: stockMovements.quantityChange,
      })
      .from(stockMovements)
      .where(and(eq(stockMovements.id, movementId), eq(stockMovements.kind, "restock")))
      .get();
    if (restock === undefined) {
      return "restock_not_found";
    }
    const result = voidMovement(gym, movementId, by, now);
    if (result === "voided") {
      writeAudit(gym, {
        tableName: "stock_movements",
        rowId: movementId,
        action: "void",
        account: { id: by.accountId, displayName: by.displayName },
        recordManilaDate: restock.manilaDate,
        reason,
        before: { quantityChange: restock.quantityChange },
        after: { voided: true },
      });
    }
    return result;
  });
}

/**
 * Sets a shelf item's count to what the owner counted on the shelf (R63). The difference is saved
 * as a correction movement with its reason, the owner's name, and the time, plus an audit row with
 * the counts before and after (KTD9). A count that already matches saves nothing.
 */
export function correctStock(
  gym: GymDatabase,
  by: EntryAccount,
  now: Date,
  form: StockCorrection,
): { stockCount: number } {
  return gym.transaction(() => {
    const product = shelfItem(gym, form.productId);
    const change = form.countedStock - product.stockCount;
    if (change === 0) {
      return { stockCount: product.stockCount };
    }
    const movementId = moveStock(gym, normalEntry(by, now), {
      kind: "correction",
      productId: product.id,
      quantityChange: change,
      correctionReason: form.reason,
    });
    writeAudit(gym, {
      tableName: "stock_movements",
      rowId: movementId,
      action: "correct",
      account: { id: by.accountId, displayName: by.displayName },
      recordManilaDate: manilaDate(now),
      reason: form.reason,
      before: { stockCount: product.stockCount },
      after: { stockCount: form.countedStock },
    });
    return { stockCount: form.countedStock };
  });
}

/** The purchase history (R26): every restock, newest first, with what was paid when it is known. */
export function restockHistory(gym: GymDatabase) {
  const voids = alias(stockMovements, "voids");
  return gym
    .select({
      id: stockMovements.id,
      productId: stockMovements.productId,
      name: products.name,
      quantity: stockMovements.quantityChange,
      amountPaidCentavos: stockMovements.amountPaidCentavos,
      occurredAt: stockMovements.occurredAt,
      manilaDate: stockMovements.manilaDate,
      entryMode: stockMovements.entryMode,
      enteredByName: stockMovements.enteredByName,
      // A restock is undone by a void movement pointing at it, never by setting voided
      voided: sql<boolean>`${voids.id} IS NOT NULL`.mapWith(Boolean),
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .leftJoin(voids, eq(voids.voidsMovementId, stockMovements.id))
    .where(eq(stockMovements.kind, "restock"))
    .orderBy(desc(stockMovements.occurredAt), desc(stockMovements.id))
    .all();
}
