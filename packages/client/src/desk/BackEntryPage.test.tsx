import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, noContent, sent, serve } from "../test-server.ts";
import { BackEntryPage } from "./BackEntryPage.tsx";

const ANA = { id: 7, name: "Ana Cruz", hasPhoto: false, expiresOn: "2026-09-30" };
const MONTHLY = {
  id: 1,
  name: "Monthly",
  priceCentavos: 80000,
  length: 1,
  lengthUnit: "month",
  retired: false,
};
const DRINK = {
  id: 1,
  name: "Energy drink",
  kind: "sealed",
  priceCentavos: 4500,
  stockCount: 6,
  lowStockLevel: 5,
  takesAddOns: false,
  needsMember: false,
};

function show(path = "/desk/paper-log") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/desk/paper-log" element={<BackEntryPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function paperTime(value: string) {
  fireEvent.change(screen.getByLabelText("Time on the paper log"), { target: { value } });
}

function searchFor(name: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "Member name" }), {
    target: { value: name },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BackEntryPage", () => {
  it("AE10: types in a member's 7:00 AM visit at the paper's time", async () => {
    serve({
      "GET /api/members?name=ana": json(200, [ANA]),
      "POST /api/outage/check-ins": noContent,
    });
    show();

    searchFor("ana");
    fireEvent.click(await screen.findByRole("button", { name: "Check in Ana Cruz" }));
    expect(await screen.findByText("Enter the date and time on the paper log")).toBeDefined();
    paperTime("2026-09-15T07:00");
    fireEvent.click(screen.getByRole("button", { name: "Check in Ana Cruz" }));

    expect((await screen.findByRole("status")).textContent).toBe(
      "Ana Cruz's visit from the paper log is saved.",
    );
    expect(sent().at(-1)).toEqual({
      request: "POST /api/outage/check-ins",
      body: { memberId: 7, occurredAt: "2026-09-15T07:00" },
    });
  });

  it("says a refused visit is listed in the daily report", async () => {
    serve({
      "GET /api/members?name=ana": json(200, [ANA]),
      "POST /api/outage/check-ins": json(409, { error: "already_used_today" }),
    });
    show();

    paperTime("2026-09-15T07:00");
    searchFor("ana");
    fireEvent.click(await screen.findByRole("button", { name: "Check in Ana Cruz" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Ana Cruz already has a visit on that day, so this one wasn't saved. The daily report lists it.",
    );
  });

  it("AE12: shows the expiry before and after a paper renewal, warns of a double payment, then saves it", async () => {
    serve({
      "GET /api/members?name=ana": json(200, [ANA]),
      "GET /api/members/7": json(200, { ...ANA, status: "expiring_soon" }),
      "GET /api/plans": json(200, [MONTHLY]),
      "POST /api/outage/renewals/preview": json(200, {
        expiresBefore: "2026-11-01",
        expiresAfter: "2026-11-30",
        paidSince: true,
      }),
      "POST /api/outage/renewals": json(201, { renewalId: 4, expiresOn: "2026-11-30" }),
    });
    show();

    searchFor("ana");
    fireEvent.click(await screen.findByRole("link", { name: "Renew Ana Cruz" }));
    fireEvent.change(await screen.findByRole("combobox", { name: "Plan" }), {
      target: { value: "1" },
    });
    paperTime("2026-09-30T17:00");
    fireEvent.click(screen.getByRole("button", { name: "Check the new expiry" }));

    const before = await screen.findByRole("region", { name: "Before you save" });
    expect(before.textContent).toContain(
      "expiry now November 1, 2026, after this paper renewal November 30, 2026",
    );
    expect(screen.getByRole("alert").textContent).toContain("this may be a double payment");
    fireEvent.click(screen.getByRole("button", { name: "Save paper renewal" }));

    expect((await screen.findByRole("status")).textContent).toBe(
      "Renewed. Ana Cruz is active through November 30, 2026.",
    );
    const body = { memberId: 7, planId: 1, method: "cash", referenceNumber: null };
    expect(sent().slice(-2)).toEqual([
      {
        request: "POST /api/outage/renewals/preview",
        body: { ...body, occurredAt: "2026-09-30T17:00" },
      },
      { request: "POST /api/outage/renewals", body: { ...body, occurredAt: "2026-09-30T17:00" } },
    ]);
  });

  it("asks for the member first when a renewal has none", () => {
    show("/desk/paper-log?kind=renewal");

    expect(screen.getByRole("link", { name: "a member's visit or renewal" })).toBeDefined();
  });

  it("types in a walk-in's paper day pass with no slip", async () => {
    serve({
      "GET /api/plans/day-pass-price": json(200, { priceCentavos: 8000 }),
      "POST /api/outage/day-passes": json(201, {
        id: 3,
        validOn: "2026-09-15",
        amountCentavos: 8000,
      }),
    });
    show();

    fireEvent.click(screen.getByRole("radio", { name: "A walk-in's day pass" }));
    paperTime("2026-09-15T16:00");
    // The button waits for the owner's price
    expect(await screen.findByText("Price: ₱80.00. Take the payment first.")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Save paper day pass" }));

    expect((await screen.findByRole("status")).textContent).toBe(
      "Paper day pass for September 15, 2026 saved, ₱80.00.",
    );
    expect(screen.queryByRole("region", { name: "Day pass slip" })).toBeNull();
    expect(sent().at(-1)).toEqual({
      request: "POST /api/outage/day-passes",
      body: { method: "cash", referenceNumber: null, occurredAt: "2026-09-15T16:00" },
    });
  });

  it("AE13: types in a paper sale, and says why a staff one from 30 hours ago needs the owner", async () => {
    serve({
      "GET /api/sales/catalog": json(200, { products: [DRINK], addOns: [] }),
      "POST /api/outage/sales": json(403, { error: "entry_needs_owner" }),
    });
    show("/desk/paper-log?kind=sale");

    fireEvent.click(await screen.findByRole("button", { name: /Energy drink/ }));
    paperTime("2026-11-24T10:00");
    fireEvent.click(screen.getByRole("button", { name: "Save paper sale" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "This is more than 24 hours old, so only the owner can enter it. Keep the paper page for the owner; the daily report lists this try.",
    );
    expect(sent().at(-1)).toEqual({
      request: "POST /api/outage/sales",
      body: {
        method: "cash",
        referenceNumber: null,
        occurredAt: "2026-11-24T10:00",
        lines: [{ productId: 1, quantity: 1, addOnIds: [], memberId: null }],
      },
    });
  });
});
