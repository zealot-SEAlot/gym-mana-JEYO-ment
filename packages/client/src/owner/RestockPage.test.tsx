import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Catalog } from "../desk/SalePage.tsx";
import { fetchMock, json, sent, serve } from "../test-server.ts";
import { RestockPage } from "./RestockPage.tsx";

const CATALOG: Catalog = {
  products: [
    {
      id: 1,
      name: "Energy drink",
      kind: "sealed",
      priceCentavos: 4500,
      stockCount: 8,
      lowStockLevel: 5,
      takesAddOns: false,
      needsMember: false,
    },
    {
      id: 2,
      name: "Protein shake",
      kind: "menu",
      priceCentavos: 12000,
      stockCount: null,
      lowStockLevel: null,
      takesAddOns: true,
      needsMember: false,
    },
  ],
  addOns: [],
};
const HISTORY = [
  {
    id: 2,
    name: "Energy drink",
    quantity: 24,
    amountPaidCentavos: 89050,
    manilaDate: "2026-11-24",
    enteredByName: "Jeyo",
    voided: false,
  },
  {
    id: 1,
    name: "Energy drink",
    quantity: 10,
    amountPaidCentavos: null,
    manilaDate: "2026-11-23",
    enteredByName: "Jeyo",
    voided: true,
  },
];

// Each form by its heading, so its boxes with the same labels can be told apart
const form = (name: string) => within(screen.getByRole("form", { name }));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("RestockPage", () => {
  it("shows the purchase history with what was paid and which restocks were voided (R26)", async () => {
    serve({
      "GET /api/sales/catalog": json(200, CATALOG),
      "GET /api/sales/restocks": json(200, HISTORY),
    });
    render(<RestockPage />);

    const rows = await screen.findAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "2026-11-24: Energy drink +24, paid ₱890.50, by Jeyo",
      "2026-11-23: Energy drink +10, by Jeyo (voided)",
    ]);
    // Only shelf items can be restocked
    expect(
      form("Record a restock")
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Choose an item", "Energy drink (8 in stock)"]);
  });

  it("records a restock without the amount paid", async () => {
    serve({
      "GET /api/sales/catalog": json(200, CATALOG),
      "GET /api/sales/restocks": json(200, []),
      "POST /api/sales/restocks": json(201, { movementId: 3, stockCount: 18 }),
    });
    render(<RestockPage />);
    const restock = form("Record a restock");

    fireEvent.change(await restock.findByRole("combobox", { name: "Item" }), {
      target: { value: "1" },
    });
    fireEvent.change(restock.getByRole("textbox", { name: "How many came in" }), {
      target: { value: "10" },
    });
    fireEvent.click(restock.getByRole("button", { name: "Record restock" }));

    expect((await screen.findByRole("status")).textContent).toBe("Restocked. 18 in stock now.");
    expect(sent().find(({ request }) => request === "POST /api/sales/restocks")?.body).toEqual({
      productId: 1,
      quantity: 10,
      amountPaid: null,
    });
  });

  it("asks for an item before sending a restock", async () => {
    serve({
      "GET /api/sales/catalog": json(200, CATALOG),
      "GET /api/sales/restocks": json(200, []),
    });
    render(<RestockPage />);

    fireEvent.click(
      await form("Record a restock").findByRole("button", { name: "Record restock" }),
    );

    expect((await screen.findByRole("alert")).textContent).toBe("Choose an item.");
    expect(screen.getByText("Enter a whole number")).toBeDefined();
  });

  it("corrects a count to what is on the shelf, with the reason (R63)", async () => {
    serve({
      "GET /api/sales/catalog": json(200, CATALOG),
      "GET /api/sales/restocks": json(200, []),
      "POST /api/sales/stock-corrections": json(200, { stockCount: 6 }),
    });
    render(<RestockPage />);
    const correct = form("Correct a count");

    fireEvent.change(await correct.findByRole("combobox", { name: "Item" }), {
      target: { value: "1" },
    });
    fireEvent.change(correct.getByRole("textbox", { name: "Counted on the shelf" }), {
      target: { value: "6" },
    });
    fireEvent.change(correct.getByRole("combobox", { name: "Reason" }), {
      target: { value: "breakage" },
    });
    fireEvent.click(correct.getByRole("button", { name: "Correct count" }));

    expect((await screen.findByRole("status")).textContent).toBe("Count set to 6.");
    expect(
      sent().find(({ request }) => request === "POST /api/sales/stock-corrections")?.body,
    ).toEqual({ productId: 1, countedStock: 6, reason: "breakage" });
  });

  it("says when the server refuses, and when the screen can't load", async () => {
    serve({
      "GET /api/sales/catalog": json(200, CATALOG),
      "GET /api/sales/restocks": json(200, []),
      "POST /api/sales/stock-corrections": json(422, { error: "product_unavailable" }),
    });
    const { unmount } = render(<RestockPage />);
    const correct = form("Correct a count");
    fireEvent.change(await correct.findByRole("combobox", { name: "Item" }), {
      target: { value: "1" },
    });
    fireEvent.change(correct.getByRole("textbox", { name: "Counted on the shelf" }), {
      target: { value: "0" },
    });
    fireEvent.change(correct.getByRole("combobox", { name: "Reason" }), {
      target: { value: "spoiled" },
    });
    fireEvent.click(correct.getByRole("button", { name: "Correct count" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "This item is no longer sold. Reload the screen.",
    );
    unmount();

    serve({});
    render(<RestockPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the gym PC.");
  });
});
