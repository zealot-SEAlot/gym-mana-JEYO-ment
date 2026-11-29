import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  addProductSchema,
  lineTotalCentavos,
  restockSchema,
  saleSchema,
  stockCorrectionSchema,
  stockWarning,
} from "./sales.ts";

// The messages validate.ts sends back, by field
function errorsFor(schema: z.ZodType, form: Record<string, unknown>) {
  const result = schema.safeParse(form);
  return result.success ? {} : z.flattenError(result.error).fieldErrors;
}

const DRINK = {
  name: " Energy drink ",
  kind: "sealed",
  price: "45.50",
  lowStockLevel: 5,
  takesAddOns: false,
  needsMember: false,
};
const SHAKE = { ...DRINK, name: "Protein shake", kind: "menu", lowStockLevel: null };

describe("stockWarning", () => {
  it("warns low at or under the level, and out of stock at zero or below (R23, AE6)", () => {
    expect(stockWarning(6, 5)).toBeNull();
    expect(stockWarning(5, 5)).toBe("low_stock");
    expect(stockWarning(1, 5)).toBe("low_stock");
    expect(stockWarning(0, 5)).toBe("out_of_stock");
    expect(stockWarning(-1, 5)).toBe("out_of_stock");
  });
});

describe("lineTotalCentavos", () => {
  it("charges every unit its price plus each add-on", () => {
    // Two shakes at ₱120 with banana (₱15) and egg (₱12.50)
    expect(
      lineTotalCentavos({
        quantity: 2,
        unitPriceCentavos: 12000,
        addOnPricesCentavos: [1500, 1250],
      }),
    ).toBe(29500);
    expect(
      lineTotalCentavos({ quantity: 3, unitPriceCentavos: 4500, addOnPricesCentavos: [] }),
    ).toBe(13500);
  });
});

describe("addProductSchema", () => {
  it("keeps the price as typed text and trims the name", () => {
    expect(addProductSchema.parse(DRINK)).toEqual({ ...DRINK, name: "Energy drink" });
    // The screen sends its own checked result, and the server checks it again the same way
    expect(addProductSchema.parse(addProductSchema.parse(DRINK))).toEqual(
      addProductSchema.parse(DRINK),
    );
  });

  it.each([["abc"], ["1.234"], ["-5"], [""]])("refuses %j as a price", (price) => {
    expect(errorsFor(addProductSchema, { ...DRINK, price })).toEqual({
      price: ["Enter a price like 800 or 800.50"],
    });
  });

  // U7's priceSchema: nothing the gym sells is free
  it("refuses a price of ₱0", () => {
    expect(errorsFor(addProductSchema, { ...DRINK, price: "0" })).toEqual({
      price: ["The price must be more than ₱0"],
    });
  });

  it("needs a warning level for a shelf item and none for a menu item", () => {
    expect(errorsFor(addProductSchema, { ...DRINK, lowStockLevel: null })).toEqual({
      lowStockLevel: ["Enter the count to warn at"],
    });
    expect(errorsFor(addProductSchema, { ...SHAKE, lowStockLevel: 3 })).toEqual({
      lowStockLevel: ["A menu item has no stock count"],
    });
    expect(errorsFor(addProductSchema, { ...SHAKE, takesAddOns: true })).toEqual({});
  });

  it("lets only a menu item take add-ons or name a member", () => {
    expect(errorsFor(addProductSchema, { ...DRINK, needsMember: true })).toEqual({
      kind: ["Only a menu item takes add-ons or names a member"],
    });
  });
});

describe("saleSchema", () => {
  const line = { productId: 1, quantity: 1, addOnIds: [2, 3], memberId: null };

  it("takes lines with the payment fields", () => {
    expect(saleSchema.parse({ method: "cash", referenceNumber: "", lines: [line] })).toEqual({
      method: "cash",
      referenceNumber: null,
      lines: [line],
    });
  });

  it("keeps the payment rules from paymentSchema", () => {
    expect(
      errorsFor(saleSchema, { method: "gcash", referenceNumber: null, lines: [line] }),
    ).toEqual({ referenceNumber: ["Type the reference number from the GCash or Maya receipt"] });
  });

  it("refuses an empty sale, a zero quantity, and an add-on chosen twice", () => {
    const sale = { method: "cash", referenceNumber: null };
    expect(errorsFor(saleSchema, { ...sale, lines: [] })).toEqual({
      lines: ["Add at least one item"],
    });
    expect(saleSchema.safeParse({ ...sale, lines: [{ ...line, quantity: 0 }] }).success).toBe(
      false,
    );
    expect(saleSchema.safeParse({ ...sale, lines: [{ ...line, addOnIds: [2, 2] }] }).success).toBe(
      false,
    );
  });
});

describe("restockSchema", () => {
  it("takes a blank amount paid as none", () => {
    expect(restockSchema.parse({ productId: 1, quantity: 10, amountPaid: " " })).toEqual({
      productId: 1,
      quantity: 10,
      amountPaid: null,
    });
    expect(restockSchema.parse({ productId: 1, quantity: 10, amountPaid: null }).amountPaid).toBe(
      null,
    );
    expect(restockSchema.parse({ productId: 1, quantity: 10, amountPaid: "350" }).amountPaid).toBe(
      "350",
    );
  });

  it("refuses an amount that isn't pesos and a quantity under 1", () => {
    expect(errorsFor(restockSchema, { productId: 1, quantity: 0, amountPaid: "abc" })).toEqual({
      quantity: ["Enter 1 or more"],
      amountPaid: ["Enter a price like 800 or 800.50"],
    });
  });
});

describe("stockCorrectionSchema", () => {
  it("needs one of the four reasons and a count of 0 or more (R63)", () => {
    expect(
      stockCorrectionSchema.parse({ productId: 1, countedStock: 6, reason: "breakage" }),
    ).toEqual({ productId: 1, countedStock: 6, reason: "breakage" });
    expect(
      errorsFor(stockCorrectionSchema, { productId: 1, countedStock: -1, reason: "lost" }),
    ).toEqual({
      countedStock: ["Enter 0 or more"],
      reason: ["Choose why the count is different"],
    });
  });
});
