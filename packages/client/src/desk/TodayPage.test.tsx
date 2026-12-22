import { manilaDate } from "@jeyos/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, serve } from "../test-server.ts";
import { TodayPage } from "./TodayPage.tsx";

const ROUTE = `GET /api/reports/daily?date=${manilaDate(new Date())}`;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function show() {
  render(
    <MemoryRouter>
      <TodayPage name="Lee" />
    </MemoryRouter>,
  );
}

describe("TodayPage", () => {
  it("shows today's visits, who is expiring, and what is low", async () => {
    serve({
      [ROUTE]: json(200, {
        checkInCounts: { total: 26 },
        expiringSoon: [{ memberId: 3, expiresOn: "2026-12-24", name: "Grace Tan" }],
        lowStock: [{ productId: 1, name: "Creatine sachet", stockCount: 2, warning: "low_stock" }],
      }),
    });
    show();

    expect(await screen.findByRole("heading", { name: "26 visits today" })).toBeDefined();
    expect(screen.getByRole("link", { name: "Grace Tan" }).getAttribute("href")).toBe(
      "/desk/members/3",
    );
    expect(screen.getByText(/^Creatine sachet:/)).toBeDefined();
  });

  it("says so when nothing needs attention", async () => {
    serve({
      [ROUTE]: json(200, { checkInCounts: { total: 1 }, expiringSoon: [], lowStock: [] }),
    });
    show();

    expect(await screen.findByRole("heading", { name: "1 visit today" })).toBeDefined();
    expect(screen.getByText("Every shelf item has enough stock.")).toBeDefined();
  });

  it("keeps the jobs usable when the report can't load", async () => {
    serve({});
    show();

    expect((await screen.findByRole("alert")).textContent).toMatch(/Can't reach the gym PC/);
    expect(screen.getByRole("link", { name: "Sell items" })).toBeDefined();
  });
});
