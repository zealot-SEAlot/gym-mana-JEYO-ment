import { describe, expect, it } from "vitest";

import { importSummary } from "./import-summary.ts";

describe("importSummary (U21)", () => {
  it("splits carried-over dates into still active and already expired on go-live day", () => {
    const expiries = ["2026-12-31", "2026-12-01", "2026-11-30", "2026-11-29", "2026-01-15"];

    // November 30 is the last active day of the third, so only the last two have expired (R55)
    expect(importSummary(expiries, "2026-11-30")).toEqual({ stillActive: 3, alreadyExpired: 2 });
  });

  it("counts nothing when nothing was entered", () => {
    expect(importSummary([], "2026-11-30")).toEqual({ stillActive: 0, alreadyExpired: 0 });
  });
});
