import { describe, expect, it } from "vitest";
import { z } from "zod";

import { correctPaymentSchema, voidSchema } from "./corrections.ts";

describe("voidSchema", () => {
  it("needs a reason, without the spaces around it", () => {
    expect(voidSchema.parse({ reason: " rang up twice " })).toEqual({ reason: "rang up twice" });
    expect(voidSchema.safeParse({ reason: "  " }).success).toBe(false);
    expect(voidSchema.safeParse({ reason: "x".repeat(201) }).success).toBe(false);
  });
});

describe("correctPaymentSchema", () => {
  it("keeps the payment rules: an e-wallet payment needs its reference number (U12 step 4)", () => {
    const result = correctPaymentSchema.safeParse({
      method: "gcash",
      referenceNumber: "",
      reason: "Paid by GCash, not cash",
    });

    expect(result.success).toBe(false);
    expect(result.success ? {} : z.flattenError(result.error).fieldErrors).toEqual({
      referenceNumber: ["Type the reference number from the GCash or Maya receipt"],
    });
  });

  it("takes a new method and reference with a reason", () => {
    expect(
      correctPaymentSchema.parse({ method: "maya", referenceNumber: "MY 12", reason: "Wrong box" }),
    ).toEqual({ method: "maya", referenceNumber: "MY 12", reason: "Wrong box" });
  });
});
