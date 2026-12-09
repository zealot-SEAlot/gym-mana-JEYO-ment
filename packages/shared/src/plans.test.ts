import { describe, expect, it } from "vitest";

import { editPlanSchema, planSchema, priceSchema, renewalSchema } from "./plans.ts";

const MONTHLY = { name: " Monthly ", price: " 800 ", length: 1, lengthUnit: "month" };

// The messages a failed safeParse gives for one field
function errorsFor(result: ReturnType<typeof planSchema.safeParse>, field: string): string[] {
  return result.success
    ? []
    : result.error.issues.filter((issue) => issue.path[0] === field).map((issue) => issue.message);
}

describe("priceSchema", () => {
  it.each([["800"], ["800.5"], ["800.50"], ["0.01"], ["999999.99"]])("accepts %j", (typed) => {
    expect(priceSchema.parse(typed)).toBe(typed);
  });

  it.each([["800.505"], ["₱800"], ["1,500"], ["-5"], [""], ["abc"], ["1000000"]])(
    "refuses %j with an example",
    (typed) => {
      expect(priceSchema.safeParse(typed).error?.issues[0]?.message).toBe(
        "Enter a price like 800 or 800.50",
      );
    },
  );

  it("refuses a price of ₱0, since a payment can't be ₱0", () => {
    expect(priceSchema.safeParse("0.00").error?.issues[0]?.message).toBe(
      "The price must be more than ₱0",
    );
  });
});

describe("planSchema", () => {
  it("trims the name and price, and accepts its own checked result again", () => {
    const checked = planSchema.parse(MONTHLY);

    expect(checked).toEqual({ name: "Monthly", price: "800", length: 1, lengthUnit: "month" });
    expect(planSchema.parse(checked)).toEqual(checked);
  });

  it("names each wrong field", () => {
    const result = planSchema.safeParse({ name: "  ", price: "x", length: 0, lengthUnit: "year" });

    expect(errorsFor(result, "name")).toEqual(["Enter the plan's name"]);
    expect(errorsFor(result, "price")).toEqual(["Enter a price like 800 or 800.50"]);
    expect(errorsFor(result, "length")).toEqual(["Enter at least 1"]);
    expect(errorsFor(result, "lengthUnit")).toEqual(["Choose days or months"]);
  });

  it("refuses a length that isn't a whole number, such as an empty number box", () => {
    expect(errorsFor(planSchema.safeParse({ ...MONTHLY, length: 1.5 }), "length")).toEqual([
      "Enter a whole number",
    ]);
    expect(errorsFor(planSchema.safeParse({ ...MONTHLY, length: Number.NaN }), "length")).toEqual([
      "Enter a whole number",
    ]);
  });

  it("needs the retired flag when editing", () => {
    expect(editPlanSchema.safeParse(MONTHLY).success).toBe(false);
    expect(editPlanSchema.parse({ ...MONTHLY, retired: true }).retired).toBe(true);
  });
});

describe("renewalSchema", () => {
  it("keeps the payment rules: an e-wallet renewal needs a reference number", () => {
    const result = renewalSchema.safeParse({
      memberId: 1,
      planId: 2,
      method: "gcash",
      referenceNumber: "",
    });

    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["referenceNumber"]);
  });

  it("names the plan when none was chosen", () => {
    const result = renewalSchema.safeParse({
      memberId: 1,
      planId: 0,
      method: "cash",
      referenceNumber: null,
    });

    expect(result.error?.issues.map((issue) => issue.message)).toEqual(["Choose a plan"]);
  });
});
