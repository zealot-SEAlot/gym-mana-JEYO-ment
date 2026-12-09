import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, serve } from "../test-server.ts";
import { ImportReconciliation } from "./ImportReconciliation.tsx";

// 12 members typed in from the logbook: 9 still active on go-live day, 3 already expired
const ENTRIES = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1,
  name: `Member ${String(i + 1).padStart(2, "0")}`,
  expiresOn: i < 9 ? "2026-12-31" : "2026-11-01",
}));
const CHECK = { goLiveDay: "2026-11-30", stillActive: 9, alreadyExpired: 3, entries: ENTRIES };
const URL = "GET /api/members/import-reconciliation?date=2026-11-30";

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers({ toFake: ["Date"] });
  // 10 AM in Manila on go-live day
  vi.setSystemTime(new Date("2026-11-30T02:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function typePaper(active: string, expired: string): void {
  fireEvent.change(screen.getByLabelText("Still active on paper"), { target: { value: active } });
  fireEvent.change(screen.getByLabelText("Already expired on paper"), {
    target: { value: expired },
  });
}

describe("ImportReconciliation (U21)", () => {
  it("shows the typed-in counts by status and says when they match the paper", async () => {
    serve({ [URL]: json(200, CHECK) });
    render(<ImportReconciliation />);
    await screen.findByText("Check these 10 against the paper");

    typePaper("9", "3");

    const rows = screen.getAllByRole("row").map((row) => row.textContent);
    expect(rows).toEqual([
      "Status on go-live dayOn paperTyped inDifference",
      "Still active990",
      "Already expired330",
    ]);
    expect(screen.getByRole("status").textContent).toBe("The typed-in totals match the paper.");
  });

  it("warns when the paper count differs, showing by how much", async () => {
    serve({ [URL]: json(200, CHECK) });
    render(<ImportReconciliation />);
    await screen.findByText("Check these 10 against the paper");

    // Says nothing until both paper totals are in
    typePaper("10", "");
    expect(screen.queryByRole("alert")).toBeNull();
    typePaper("10", "3");

    expect(screen.getByRole("row", { name: /Still active/ }).textContent).toBe("Still active109-1");
    expect(screen.getByRole("alert").textContent).toContain("differ from the paper");
  });

  it("picks 10 different typed-in entries to check line by line, and 10 others on request", async () => {
    serve({ [URL]: json(200, CHECK) });
    render(<ImportReconciliation />);
    const sample = await screen.findByRole("list", { name: "Entries to check" });

    const names = within(sample)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(names).toHaveLength(10);
    expect(new Set(names).size).toBe(10);
    for (const name of names) {
      expect(name).toMatch(/^Member \d\d, active through (December 31|November 1), 2026$/);
    }
    fireEvent.click(screen.getByRole("button", { name: "Pick 10 others" }));
    expect(within(sample).getAllByRole("listitem")).toHaveLength(10);
    // Every entry is listed too, for finding a missing or extra one
    expect(
      within(screen.getByRole("list", { name: "All typed-in members" })).getAllByRole("listitem"),
    ).toHaveLength(12);
  });

  it("loads another go-live day, and shows a failure", async () => {
    serve({
      [URL]: json(200, CHECK),
      "GET /api/members/import-reconciliation?date=2026-12-01": json(403, {
        error: "not_allowed",
      }),
    });
    render(<ImportReconciliation />);
    await screen.findByText("Check these 10 against the paper");

    fireEvent.change(screen.getByLabelText("Go-live day"), { target: { value: "2026-12-01" } });

    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
