import { describe, expect, it } from "vitest";

import { statusOn } from "./status.ts";

describe("statusOn (R10)", () => {
  it("AE4: on September 15, an expiry of September 22 is expiring soon", () => {
    expect(statusOn("2026-09-22", "2026-09-15")).toBe("expiring_soon");
  });

  it("AE4: on September 15, an expiry of September 23 is active", () => {
    expect(statusOn("2026-09-23", "2026-09-15")).toBe("active");
  });

  it("counts the expiry day itself as expiring soon, still active", () => {
    expect(statusOn("2026-09-15", "2026-09-15")).toBe("expiring_soon");
  });

  it("shows a member whose expiry was yesterday as expired today", () => {
    expect(statusOn("2026-09-14", "2026-09-15")).toBe("expired");
  });

  it("shows a member who has never been active as expired", () => {
    expect(statusOn(null, "2026-09-15")).toBe("expired");
  });

  it("counts across a month end and a year end", () => {
    expect(statusOn("2027-01-03", "2026-12-27")).toBe("expiring_soon");
    expect(statusOn("2027-01-04", "2026-12-27")).toBe("active");
  });
});
