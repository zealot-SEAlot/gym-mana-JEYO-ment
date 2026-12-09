// Every change to a shelf item's stock count goes through here (R23, R26, R63, U10). Each one
// saves a movement and changes the count in the same transaction, so the count always equals the
// sum of the item's movements, and stock on an earlier day can be worked out again (stockOn).
import { products, stockMovements } from "@jeyos/domain";
import type { CorrectionReason } from "@jeyos/shared";
import Database from "better-sqlite3";
import { eq, sql } from "drizzle-orm";

import type { SignedIn } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { entryColumns } from "../payments/entry-context.ts";
import type { EntryContext } from "../payments/entry-context.ts";

/** What one movement is, apart from its record columns. Each kind fills only its own fields. */
export type Movement =
  | {
      kind: "restock";
      productId: number;
      quantityChange: number;
      amountPaidCentavos: number | null;
    }
  | { kind: "sale"; productId: number; quantityChange: number; saleLineId: number }
  | {
      kind: "correction";
      productId: number;
      quantityChange: number;
      correctionReason: CorrectionReason;
    };

/**
 * Saves one movement with the entry context's record columns and moves the count by the same
 * amount. Returns the movement's id. Call it inside the caller's transaction, with the database
 * itself, so a failure rolls both back.
 */
export function moveStock(gym: GymDatabase, context: EntryContext, movement: Movement): number {
  if (!gym.$client.inTransaction) {
    throw new Error("moveStock must run inside the transaction of what moved the stock");
  }
  const { id } = gym
    .insert(stockMovements)
    .values({ ...entryColumns(context), ...movement })
    .returning({ id: stockMovements.id })
    .get();
  changeCount(gym, movement.productId, movement.quantityChange);
  return id;
}

// stock_count + change in one statement, so two desks selling the same drink can't both read 6
// and both write 5
function changeCount(gym: GymDatabase, productId: number, change: number): void {
  gym
    .update(products)
    .set({ stockCount: sql`${products.stockCount} + ${change}` })
    .where(eq(products.id, productId))
    .run();
}

/**
 * Undoes one restock or sale movement with a void movement of the opposite amount (KTD19). The
 * void takes the original's time and Manila date, so that day's stock is worked out again without
 * it (R61); its entered time and account say who voided it and when, and the caller's audit row
 * says why. A movement already voided is left alone, which makes a repeated void harmless: the
 * database allows one void per movement (voids_movement_id is unique).
 */
export function voidMovement(
  gym: GymDatabase,
  movementId: number,
  by: Pick<SignedIn, "accountId" | "displayName">,
  now: Date,
): "voided" | "already_voided" {
  if (!gym.$client.inTransaction) {
    throw new Error("voidMovement must run inside the transaction of what is being voided");
  }
  const original = gym.select().from(stockMovements).where(eq(stockMovements.id, movementId)).get();
  // The callers find the movement first, so a missing one is a bug in the caller
  if (original === undefined || (original.kind !== "restock" && original.kind !== "sale")) {
    throw new Error(`Only a restock or a sale movement can be voided, not ${movementId}`);
  }
  try {
    gym
      .insert(stockMovements)
      .values({
        occurredAt: original.occurredAt,
        enteredAt: now.toISOString(),
        manilaDate: original.manilaDate,
        entryMode: "normal",
        enteredByAccountId: by.accountId,
        enteredByName: by.displayName,
        productId: original.productId,
        kind: "void",
        quantityChange: -original.quantityChange,
        voidsMovementId: original.id,
      })
      .run();
  } catch (error) {
    // stock_movements.voids_movement_id: this movement already has its void. The failed statement
    // leaves the caller's transaction open, so it can carry on
    if (error instanceof Database.SqliteError && error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return "already_voided";
    }
    throw error;
  }
  changeCount(gym, original.productId, -original.quantityChange);
  return "voided";
}
