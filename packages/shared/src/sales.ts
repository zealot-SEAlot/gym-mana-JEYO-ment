// The product list, sales, restocks, and stock corrections (R22 to R26, R63, U10), shared so the
// sale and owner screens and the server agree. Like the payment form, a sale never carries an
// amount: the server works it out from the product and add-on prices (R4).
import { z } from "zod";

import { pesosToCentavos } from "./money.ts";
import { paymentSchema } from "./payments.ts";

// sealed: an item on the shelf with a stock count, like an energy drink. menu: made or given at
// the desk with no stock count, like a shake or coaching (schema session, block 6). Here in shared
// so the database schema and the owner's product form use the same names, like PAYMENT_METHODS
export const PRODUCT_KINDS = ["sealed", "menu"] as const;

// Why the owner set a count to what is on the shelf (R63)
export const CORRECTION_REASONS = ["breakage", "spoiled", "miscount", "other"] as const;

export type CorrectionReason = (typeof CORRECTION_REASONS)[number];

/**
 * The warning a sealed item's count earns (R23, AE6): out of stock at zero or below, low stock at
 * or under the owner's level for that product, and none otherwise. The sale screen and the daily
 * report's low-stock list both use this one rule.
 */
export function stockWarning(
  stockCount: number,
  lowStockLevel: number,
): "out_of_stock" | "low_stock" | null {
  if (stockCount <= 0) {
    return "out_of_stock";
  }
  return stockCount <= lowStockLevel ? "low_stock" : null;
}

/**
 * What one sale line costs: each unit at its price when sold, plus every add-on chosen for it,
 * which applies to every unit on the line (block 6). The server saves this as the sale's payment, the
 * daily report adds it up again, and the sale screen shows it, so all three always agree.
 */
export function lineTotalCentavos(line: {
  quantity: number;
  unitPriceCentavos: number;
  addOnPricesCentavos: readonly number[];
}): number {
  const addOns = line.addOnPricesCentavos.reduce((sum, price) => sum + price, 0);
  return line.quantity * (line.unitPriceCentavos + addOns);
}

// A price or amount typed as pesos, like "85" or "85.50". It stays text, so the screen can send
// its own checked result and the server checks it again the same way; the server turns it into
// centavos with pesosToCentavos (KTD7)
const pesosSchema = z
  .string()
  .trim()
  .refine((typed) => {
    try {
      pesosToCentavos(typed);
      return true;
    } catch {
      return false;
    }
  }, "Type an amount like 85 or 85.50");

const nameSchema = z.string().trim().min(1, "Enter a name").max(60, "Use at most 60 characters");

// A whole count, like a stock level or a quantity
const countSchema = (largest: number) =>
  z
    .number("Enter a whole number")
    .int("Enter a whole number")
    .min(0, "Enter 0 or more")
    .max(largest, `Enter at most ${largest}`);

/** The owner's new product (R22). A sealed item starts at 0 in stock: a restock adds the first ones. */
export const addProductSchema = z
  .object({
    name: nameSchema,
    kind: z.enum(PRODUCT_KINDS, "Choose a shelf item or a menu item"),
    price: pesosSchema,
    // Sealed items only: the sale screen warns at or under this count (R23)
    lowStockLevel: countSchema(10_000).nullable(),
    // Menu items only: shakes take add-ons, and coaching names the member it is for (R24)
    takesAddOns: z.boolean(),
    needsMember: z.boolean(),
  })
  // The database refuses these too (products_sealed_or_menu); these name the box
  .refine((product) => product.kind === "menu" || product.lowStockLevel !== null, {
    path: ["lowStockLevel"],
    message: "Enter the count to warn at",
  })
  .refine((product) => product.kind === "sealed" || product.lowStockLevel === null, {
    path: ["lowStockLevel"],
    message: "A menu item has no stock count",
  })
  .refine((product) => product.kind === "menu" || (!product.takesAddOns && !product.needsMember), {
    path: ["kind"],
    message: "Only a menu item takes add-ons or names a member",
  });

export type AddProduct = z.infer<typeof addProductSchema>;

/**
 * The owner's change to a product. The kind never changes, so a shelf item keeps its stock
 * history. A new price applies to sales from now on; old sales keep the price they were sold at.
 * lowStockLevel is ignored for a menu item.
 */
export const updateProductSchema = z.object({
  name: nameSchema,
  price: pesosSchema,
  lowStockLevel: countSchema(10_000).nullable(),
  // Retired items leave the sale screen, but old sales keep pointing at them
  retired: z.boolean(),
});

export type UpdateProduct = z.infer<typeof updateProductSchema>;

/** A priced extra for shakes, like banana or egg (R24). */
export const addOnSchema = z.object({ name: nameSchema, price: pesosSchema });

export const updateAddOnSchema = addOnSchema.safeExtend({ retired: z.boolean() });

export type AddOn = z.infer<typeof addOnSchema>;
export type UpdateAddOn = z.infer<typeof updateAddOnSchema>;

const idSchema = z.number().int().positive();

/** One product on a sale: how many, its add-ons, and the member a coaching line is for. */
export const saleLineSchema = z.object({
  productId: idSchema,
  quantity: countSchema(99).min(1, "Enter 1 or more"),
  // Each add-on applies to every unit on the line, and is chosen once
  addOnIds: z
    .array(idSchema)
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length, "Choose each add-on once"),
  memberId: idSchema.nullable(),
});

/** A sale at the desk (R22 to R24, F4): its lines and how it was paid. */
export const saleSchema = paymentSchema.safeExtend({
  lines: z.array(saleLineSchema).min(1, "Add at least one item").max(50),
});

export type SaleLine = z.infer<typeof saleLineSchema>;
export type Sale = z.infer<typeof saleSchema>;

/** The owner's restock (R26). The amount paid is optional: the owner enters it when they have it. */
export const restockSchema = z.object({
  productId: idSchema,
  quantity: countSchema(10_000).min(1, "Enter 1 or more"),
  // A blank box is no amount
  amountPaid: z
    .string()
    .trim()
    .transform((typed) => (typed === "" ? null : typed))
    .pipe(pesosSchema.nullable())
    // The screen sends its own checked result, where a blank amount is already null
    .nullable(),
});

export type Restock = z.infer<typeof restockSchema>;

/** The owner sets a shelf item's count to what is actually there (R63). */
export const stockCorrectionSchema = z.object({
  productId: idSchema,
  countedStock: countSchema(10_000),
  reason: z.enum(CORRECTION_REASONS, "Choose why the count is different"),
});

export type StockCorrection = z.infer<typeof stockCorrectionSchema>;
