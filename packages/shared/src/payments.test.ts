import { describe, expect, it } from "vitest";
import { z } from "zod";

import { paymentSchema } from "./payments.ts";

// The messages validate.ts sends back, by field
function errorsFor(payment: Record<string, unknown>) {
  const result = paymentSchema.safeParse(payment);
  return result.success ? {} : z.flattenError(result.error).fieldErrors;
}

describe("paymentSchema", () => {
  it("takes cash with no reference number", () => {
    expect(paymentSchema.parse({ method: "cash", referenceNumber: "" })).toEqual({
      method: "cash",
      referenceNumber: null,
    });
  });

  it("keeps an e-wallet reference as typed, apart from spaces at either end", () => {
    expect(paymentSchema.parse({ method: "gcash", referenceNumber: "  10 23 abC " })).toEqual({
      method: "gcash",
      referenceNumber: "10 23 abC",
    });
  });

  it.each([["gcash"], ["maya"]])("refuses %s with no reference number", (method) => {
    const message = ["Type the reference number from the GCash or Maya receipt"];
    expect(errorsFor({ method, referenceNumber: "   " })).toEqual({ referenceNumber: message });
    expect(errorsFor({ method, referenceNumber: null })).toEqual({ referenceNumber: message });
  });

  it("refuses a reference number on a cash payment", () => {
    expect(errorsFor({ method: "cash", referenceNumber: "1023" })).toEqual({
      referenceNumber: ["A cash payment has no reference number"],
    });
  });

  it("refuses an unknown method and an overlong reference", () => {
    expect(errorsFor({ method: "card", referenceNumber: null })).toEqual({
      method: ["Choose cash, GCash, or Maya"],
    });
    expect(errorsFor({ method: "maya", referenceNumber: "1".repeat(41) })).toEqual({
      referenceNumber: ["Use at most 40 characters"],
    });
  });

  // Each would get a different duplicate-check key from "AB12" and slip past it
  it.each([
    ["a tab", "AB\t12"],
    ["a non-breaking space", "AB 12"],
    ["a zero-width space", "AB​12"],
    ["punctuation", "AB-12"],
  ])("refuses a reference with %s inside", (_what, referenceNumber) => {
    expect(errorsFor({ method: "gcash", referenceNumber })).toEqual({
      referenceNumber: ["Use only letters, digits, and spaces"],
    });
  });

  it("accepts its own checked output, which the screens send", () => {
    for (const payment of [
      { method: "cash", referenceNumber: "" },
      { method: "maya", referenceNumber: " MY 12 " },
    ]) {
      const checked = paymentSchema.parse(payment);
      expect(paymentSchema.parse(checked)).toEqual(checked);
    }
  });

  it("keeps both rules when a form adds its own fields", () => {
    const renewal = paymentSchema.safeExtend({ planId: z.number() });

    expect(renewal.safeParse({ planId: 1, method: "gcash", referenceNumber: null }).success).toBe(
      false,
    );
    expect(renewal.parse({ planId: 1, method: "cash", referenceNumber: null })).toEqual({
      planId: 1,
      method: "cash",
      referenceNumber: null,
    });
  });
});
