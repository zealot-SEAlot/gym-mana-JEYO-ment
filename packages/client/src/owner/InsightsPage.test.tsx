import { DEFAULT_INSIGHT_SETTINGS } from "@jeyos/shared";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { InsightsPage } from "./InsightsPage.tsx";
import type { Insights } from "./InsightsPage.tsx";

const EMPTY: Insights = {
  demo: false,
  today: "2026-11-30",
  rules: DEFAULT_INSIGHT_SETTINGS,
  members: [],
  products: [],
};

const ENDS = { expiresOn: "2026-12-20", daysLeft: 20 };
const CHECKED = { recentDays: 14, usualVisits: 24, usualDays: 56 };

const FOUND: Insights = {
  ...EMPTY,
  members: [
    { memberId: 1, name: "Ben Dizon", verdict: "at_risk", ...ENDS, ...CHECKED, recentVisits: 1 },
    { memberId: 2, name: "Ana Santos", verdict: "steady", ...ENDS, ...CHECKED, recentVisits: 6 },
    {
      memberId: 3,
      name: "Ella Mendoza",
      verdict: "more_data",
      ...ENDS,
      firstVisitOn: "2026-11-18",
    },
    { memberId: 4, name: "Gil Tan", verdict: "more_data", ...ENDS, firstVisitOn: null },
  ],
  products: [
    {
      productId: 1,
      name: "Energy drink",
      stockCount: 10,
      verdict: "restock",
      soldRecently: 28,
      recentDays: 14,
      daysLeft: 5,
      runsOutOn: "2026-12-05",
    },
    {
      productId: 2,
      name: "Bottled water",
      stockCount: 63,
      verdict: "enough",
      soldRecently: 42,
      recentDays: 14,
      daysLeft: 21,
      runsOutOn: "2026-12-21",
    },
    { productId: 3, name: "Protein bar", stockCount: 16, verdict: "not_selling", recentDays: 14 },
    {
      productId: 4,
      name: "Pre-workout sachet",
      stockCount: 24,
      verdict: "more_data",
      trackedSince: "2026-11-24",
    },
  ],
};

function renderPage(): void {
  render(
    <MemoryRouter>
      <InsightsPage />
    </MemoryRouter>,
  );
}

const section = (name: string) => screen.getByRole("region", { name });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("InsightsPage", () => {
  it("says what it noticed about a member, the numbers behind it, and what the owner could do", async () => {
    serve({ "GET /api/insights": json(200, FOUND) });
    renderPage();

    const members = await screen.findByRole("region", { name: "Members who may not renew" });
    const [ben] = within(within(members).getAllByRole("list")[0]!).getAllByRole("listitem");
    expect(ben!.textContent).toBe(
      "Ben DizonWhat we noticed: 1 visit in the last 14 days, about 0.5 a week. Before that, 24 visits in 56 days, about 3 a week. That is less than half their usual visits.Membership ends: December 20, 2026, in 20 days.What you could do: Contact Ben Dizon before then, ask how they are, and remind them to renew. Their phone number is on their page.",
    );
    expect(within(ben!).getByRole("link", { name: "Ben Dizon" }).getAttribute("href")).toBe(
      "/desk/members/1",
    );
    expect(within(members).getByText(/1 other member whose membership ends/).textContent).toBe(
      "1 other member whose membership ends in the next 30 days is visiting about as usual.",
    );
    expect(
      within(members)
        .getAllByRole("listitem")
        .slice(1)
        .map((item) => item.textContent),
    ).toEqual([
      "Ella Mendoza: first visit November 18, 2026. Membership ends December 20, 2026, in 20 days.",
      "Gil Tan: no visits recorded yet. Membership ends December 20, 2026, in 20 days.",
    ]);
  });

  it("flags the shelf item about to run out and lists the rest with their reasons", async () => {
    serve({ "GET /api/insights": json(200, FOUND) });
    renderPage();

    const products = await screen.findByRole("region", { name: "Shelf items that may run out" });
    expect(
      within(products)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Energy drinkWhat we noticed: 28 sold in the last 14 days, about 2 a day. 10 left, so at that rate it runs out in about 5 days, around December 5, 2026.What you could do: Restock it now.",
      "Bottled water: 63 left, selling about 3 a day, so about 21 days, until around December 21, 2026.",
      "Protein bar: 16 left, none sold in the last 14 days, so no run-out day to predict.",
      "Pre-workout sachet: 24 left, first stocked November 24, 2026, so its sales rate isn't known yet.",
    ]);
  });

  it("says when an item is already gone or will be within the day", async () => {
    const gone = { ...FOUND.products[0]!, stockCount: 0, daysLeft: 0, runsOutOn: "2026-11-30" };
    const almost = { ...FOUND.products[0]!, productId: 5, stockCount: 1, daysLeft: 0.5 };
    serve({ "GET /api/insights": json(200, { ...EMPTY, products: [gone, almost] }) });
    renderPage();

    const products = await screen.findByRole("region", { name: "Shelf items that may run out" });
    const [first, second] = within(products).getAllByRole("listitem");
    expect(first!.textContent).toContain("about 2 a day. None are left on the shelf.");
    expect(second!.textContent).toContain("1 left, so at that rate it runs out within a day");
  });

  it("AE8: says more data is needed, and that nobody is flagged yet", async () => {
    serve({
      "GET /api/insights": json(200, {
        ...EMPTY,
        members: [FOUND.members[2]],
        products: [FOUND.products[3]],
      }),
    });
    renderPage();

    const members = await screen.findByRole("region", { name: "Members who may not renew" });
    expect(
      within(members).getByText(
        "No member whose membership ends in the next 30 days has dropped their visits.",
      ),
    ).toBeDefined();
    expect(within(members).getByRole("heading", { name: "Not enough visits yet to check" }));
    expect(
      within(section("Shelf items that may run out")).getByText(
        "No shelf item will run out in the next 7 days.",
      ),
    ).toBeDefined();
    expect(screen.queryByText(/sample history/)).toBeNull();
  });

  it("says when the insights come from sample history", async () => {
    serve({ "GET /api/insights": json(200, { ...EMPTY, demo: true }) });
    renderPage();

    expect(
      await screen.findByText("These come from sample history, not the gym's records."),
    ).toBeDefined();
  });

  it("names a share other than half in the owner's words", async () => {
    serve({
      "GET /api/insights": json(200, {
        ...FOUND,
        rules: { ...DEFAULT_INSIGHT_SETTINGS, dropPercent: 60 },
      }),
    });
    renderPage();

    expect(await screen.findByText(/less than 60% of their usual visits/)).toBeDefined();
  });

  it("saves the owner's numbers and works the insights out again with them", async () => {
    serve({
      "GET /api/insights": json(200, EMPTY),
      "PATCH /api/insights/rules": json(200, { ...DEFAULT_INSIGHT_SETTINGS, reorderDays: 10 }),
    });
    renderPage();

    const box = await screen.findByLabelText<HTMLInputElement>(
      "Flag a shelf item that will last this many days or fewer",
    );
    expect(box.value).toBe("7");
    fireEvent.change(box, { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the numbers" }));

    expect((await screen.findByRole("status")).textContent).toBe(
      "Numbers saved. The insights below use them.",
    );
    expect(sent()).toEqual([
      { request: "GET /api/insights", body: undefined },
      {
        request: "PATCH /api/insights/rules",
        body: { ...DEFAULT_INSIGHT_SETTINGS, reorderDays: 10 },
      },
      { request: "GET /api/insights", body: undefined },
    ]);
  });

  it("names the box for a number that isn't one, before sending anything", async () => {
    serve({ "GET /api/insights": json(200, EMPTY) });
    renderPage();

    fireEvent.change(await screen.findByLabelText("Recent days to look at, for visits and sales"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save the numbers" }));

    expect(await screen.findByText("Enter a whole number")).toBeDefined();
    expect(sent()).toHaveLength(1);
  });

  it("shows the server's reason when it refuses the numbers", async () => {
    serve({
      "GET /api/insights": json(200, EMPTY),
      "PATCH /api/insights/rules": json(400, {
        error: "invalid_request",
        details: { fields: { historyWeeks: ["Use more weeks than the recent days cover"] } },
      }),
    });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Save the numbers" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Check the numbers below.");
    expect(screen.getByText("Use more weeks than the recent days cover")).toBeDefined();
  });

  it("says when the gym PC can't be reached", async () => {
    serve({});
    renderPage();

    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the gym PC");
  });
});
