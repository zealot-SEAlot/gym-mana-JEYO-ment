import { describe, expect, it } from "vitest";

import { closingTimeSchema, paperCheckInSchema, paperDayPassSchema } from "./outage.ts";

describe("paper record schemas", () => {
  it("keeps the paper log's Manila time as text for the server to read", () => {
    expect(paperCheckInSchema.parse({ memberId: 3, occurredAt: "2026-09-15T07:00" })).toEqual({
      memberId: 3,
      occurredAt: "2026-09-15T07:00",
    });
  });

  it("names the time box when the time is missing or not a real time", () => {
    for (const occurredAt of [undefined, "2026-02-30T07:00"]) {
      const result = paperCheckInSchema.safeParse({ memberId: 3, occurredAt });
      expect(result.success ? [] : result.error.issues.map((issue) => issue.path[0])).toEqual([
        "occurredAt",
      ]);
    }
  });

  it("keeps the payment rules, so an e-wallet day pass still needs its reference", () => {
    const result = paperDayPassSchema.safeParse({
      method: "gcash",
      referenceNumber: "",
      occurredAt: "2026-09-15T07:00",
    });
    expect(result.success ? [] : result.error.issues.map((issue) => issue.path[0])).toEqual([
      "referenceNumber",
    ]);
  });
});

describe("closingTimeSchema", () => {
  it.each([["21:00"], ["00:00"], ["23:59"]])("accepts %j", (closingTime) => {
    expect(closingTimeSchema.parse({ closingTime })).toEqual({ closingTime });
  });

  it.each([["24:00"], ["9:00"], ["9 PM"], [""]])("refuses %j", (closingTime) => {
    expect(closingTimeSchema.safeParse({ closingTime }).success).toBe(false);
  });
});
