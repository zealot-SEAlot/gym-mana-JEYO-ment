// The sales part of the daily report, and stock on any day (R23, R28, R61, U10). Built in U10 for
// U11's report, and for the gym PC's publish job (KTD13), which runs these same queries.
// Everything is worked out from the stored records each time, never from stored totals, so a void
// or a back-entry changes the day it belongs to without anyone fixing a total by hand (R61).
import { stockWarning } from "@jeyos/shared";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";

import { products, saleLineAddOns, saleLines, sales } from "../schema/sales.ts";
import { stockMovements } from "../schema/stock.ts";

/** Any synchronous Drizzle database: the gym PC's file, or the publish job's copy of it. */
export type ReadDatabase = BaseSQLiteDatabase<"sync", unknown>;

/**
 * What one sale line costs: each unit at its price when sold, plus every add-on chosen for it,
 * which applies to every unit on the line (block 6). The sale saves this as its payment (U10), and
 * the report adds it up again here, so the two always agree.
 */
export function lineTotalCentavos(line: {
  quantity: number;
  unitPriceCentavos: number;
  addOnPricesCentavos: readonly number[];
}): number {
  const addOns = line.addOnPricesCentavos.reduce((sum, price) => sum + price, 0);
  return line.quantity * (line.unitPriceCentavos + addOns);
}

/**
 * Each shelf item's stock count at the end of a Manila day: the sum of its movements up to that
 * date, not today's count, so reopening an old report shows what that day had (U11). Retired
 * items are left out.
 */
export function stockOn(db: ReadDatabase, manilaDate: string) {
  return db
    .select({
      productId: products.id,
      name: products.name,
      // Sealed items always have one (products_sealed_or_menu)
      lowStockLevel: sql<number>`${products.lowStockLevel}`,
      stockCount: sql<number>`coalesce(sum(${stockMovements.quantityChange}), 0)`,
    })
    .from(products)
    .leftJoin(
      stockMovements,
      and(eq(stockMovements.productId, products.id), lte(stockMovements.manilaDate, manilaDate)),
    )
    .where(and(eq(products.kind, "sealed"), eq(products.retired, false)))
    .groupBy(products.id)
    .orderBy(asc(products.name))
    .all();
}

/** One product's sales on the day: how many were sold and what they brought in, add-ons included. */
export interface ProductSales {
  productId: number;
  name: string;
  kind: "sealed" | "menu";
  quantity: number;
  totalCentavos: number;
}

/**
 * The daily report's sales section for one Manila day (R28): product and shake sales, their
 * total, and the shelf items low or out of stock at the end of that day. Voided sales are left out.
 * The cash and e-wallet split comes from the day's payments, which U11 reads for every kind.
 */
export function salesSection(db: ReadDatabase, manilaDate: string) {
  const lines = db
    .select({
      id: saleLines.id,
      productId: saleLines.productId,
      name: products.name,
      kind: products.kind,
      quantity: saleLines.quantity,
      unitPriceCentavos: saleLines.unitPriceCentavos,
    })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .innerJoin(products, eq(products.id, saleLines.productId))
    .where(and(eq(sales.manilaDate, manilaDate), eq(sales.voided, false)))
    .all();
  const addOnPrices = new Map<number, number[]>();
  if (lines.length > 0) {
    const chosen = db
      .select({ lineId: saleLineAddOns.saleLineId, price: saleLineAddOns.priceCentavos })
      .from(saleLineAddOns)
      .where(
        inArray(
          saleLineAddOns.saleLineId,
          lines.map((line) => line.id),
        ),
      )
      .all();
    for (const { lineId, price } of chosen) {
      addOnPrices.set(lineId, [...(addOnPrices.get(lineId) ?? []), price]);
    }
  }

  const byProduct = new Map<number, ProductSales>();
  for (const line of lines) {
    const row = byProduct.get(line.productId) ?? {
      productId: line.productId,
      name: line.name,
      kind: line.kind,
      quantity: 0,
      totalCentavos: 0,
    };
    row.quantity += line.quantity;
    row.totalCentavos += lineTotalCentavos({
      ...line,
      addOnPricesCentavos: addOnPrices.get(line.id) ?? [],
    });
    byProduct.set(line.productId, row);
  }
  const productSales = [...byProduct.values()].sort((a, b) => a.name.localeCompare(b.name));

  return {
    products: productSales,
    totalCentavos: productSales.reduce((sum, row) => sum + row.totalCentavos, 0),
    // ponytail: uses each item's low-stock level and retired flag as they are now, not as they
    // were that day. Keep a history of levels if the owner changes them often enough to matter
    lowStock: stockOn(db, manilaDate).flatMap((item) => {
      const warning = stockWarning(item.stockCount, item.lowStockLevel);
      return warning === null ? [] : [{ ...item, warning }];
    }),
  };
}

/**
 * The coaching sessions sold for a member, each on its Manila date, for the member's online view
 * (R24, R43). Voided sales are left out. U18's publish job reads this.
 */
export function coachingSessionsOf(db: ReadDatabase, memberId: number) {
  return db
    .select({ manilaDate: sales.manilaDate, name: products.name, quantity: saleLines.quantity })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .innerJoin(products, eq(products.id, saleLines.productId))
    .where(and(eq(saleLines.memberId, memberId), eq(sales.voided, false)))
    .orderBy(asc(sales.occurredAt), asc(saleLines.id))
    .all();
}
