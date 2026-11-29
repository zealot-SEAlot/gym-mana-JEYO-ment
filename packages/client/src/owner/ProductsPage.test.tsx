import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Catalog } from "../desk/SalePage.tsx";
import { fetchMock, json, noContent, sent, serve } from "../test-server.ts";
import { pesosText, ProductsPage } from "./ProductsPage.tsx";

const CATALOG: Catalog = {
  products: [
    {
      id: 1,
      name: "Energy drink",
      kind: "sealed",
      priceCentavos: 4550,
      stockCount: 6,
      lowStockLevel: 5,
      takesAddOns: false,
      needsMember: false,
    },
  ],
  addOns: [{ id: 7, name: "Banana", priceCentavos: 1500 }],
};

const type = (name: string, value: string) => {
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("pesosText", () => {
  it("writes whole centavos as pesos for a price box", () => {
    expect(pesosText(4550)).toBe("45.50");
    expect(pesosText(5)).toBe("0.05");
  });
});

describe("ProductsPage", () => {
  it("lists the items with price and stock, and the add-ons", async () => {
    serve({ "GET /api/sales/catalog": json(200, CATALOG) });
    render(<ProductsPage />);

    expect((await screen.findByText("Energy drink")).closest("p")?.textContent).toBe(
      "Energy drink · ₱45.50 · 6 in stock, warns at 5",
    );
    expect(screen.getByText("Banana").closest("p")?.textContent).toBe("Banana · ₱15.00");
  });

  it("adds a shelf item with its warning level, and says it starts at 0 in stock", async () => {
    serve({
      "GET /api/sales/catalog": json(200, { products: [], addOns: [] }),
      "POST /api/sales/products": json(201, { id: 2 }),
    });
    render(<ProductsPage />);

    type("Name", "Water");
    type("Price in pesos", "20");
    type("Warn when stock is at or under", "10");
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect((await screen.findByRole("status")).textContent).toBe(
      "Added Water, with 0 in stock. Record a restock to add the first ones.",
    );
    expect(sent()[1]).toEqual({
      request: "POST /api/sales/products",
      body: {
        name: "Water",
        kind: "sealed",
        price: "20",
        lowStockLevel: 10,
        takesAddOns: false,
        needsMember: false,
      },
    });
  });

  it("adds a shake that takes add-ons, and says when the name is taken", async () => {
    serve({
      "GET /api/sales/catalog": json(200, { products: [], addOns: [] }),
      "POST /api/sales/products": json(409, { error: "name_taken" }),
    });
    render(<ProductsPage />);

    type("Name", "Protein shake");
    fireEvent.change(screen.getByRole("combobox", { name: "Kind" }), { target: { value: "menu" } });
    type("Price in pesos", "120");
    fireEvent.click(screen.getByRole("checkbox", { name: "Takes add-ons, like a shake" }));
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Another item already has this name. Pick another.",
    );
    expect(sent()[1]?.body).toMatchObject({ kind: "menu", lowStockLevel: null, takesAddOns: true });
  });

  it("names a wrong price before sending anything", async () => {
    serve({ "GET /api/sales/catalog": json(200, CATALOG) });
    render(<ProductsPage />);

    type("Add-on name", "Egg");
    type("Add-on price in pesos", "twelve");
    fireEvent.click(screen.getByRole("button", { name: "Add add-on" }));

    expect(await screen.findByText("Type an amount like 85 or 85.50")).toBeDefined();
    expect(sent()).toHaveLength(1);
  });

  it("changes a price, retires an item, and adds and changes an add-on", async () => {
    serve({
      "GET /api/sales/catalog": json(200, CATALOG),
      "PATCH /api/sales/products/1": noContent,
      "POST /api/sales/add-ons": json(201, { id: 8 }),
      "PATCH /api/sales/add-ons/7": noContent,
    });
    render(<ProductsPage />);

    // The item's own row, not the add form below it, which has a price box too
    const row = within((await screen.findByText("Energy drink")).closest("li")!);
    fireEvent.click(row.getByText("Change Energy drink"));
    fireEvent.change(row.getByRole("textbox", { name: "Price in pesos" }), {
      target: { value: "50" },
    });
    fireEvent.click(row.getByRole("button", { name: "Save Energy drink" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Saved Energy drink. Earlier sales keep their prices.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retire Energy drink", hidden: true }));
    expect(await screen.findByText(/Retired Energy drink/)).toBeDefined();

    type("Add-on name", "Egg");
    type("Add-on price in pesos", "12.50");
    fireEvent.click(screen.getByRole("button", { name: "Add add-on" }));
    expect(await screen.findByText("Added Egg.")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Retire Banana", hidden: true }));
    expect(await screen.findByText("Retired Banana.")).toBeDefined();

    expect(sent().filter(({ request }) => !request.startsWith("GET"))).toEqual([
      {
        request: "PATCH /api/sales/products/1",
        body: { name: "Energy drink", price: "50", lowStockLevel: 5, retired: false },
      },
      {
        request: "PATCH /api/sales/products/1",
        body: { name: "Energy drink", price: "50", lowStockLevel: 5, retired: true },
      },
      { request: "POST /api/sales/add-ons", body: { name: "Egg", price: "12.50" } },
      {
        request: "PATCH /api/sales/add-ons/7",
        body: { name: "Banana", price: "15.00", retired: true },
      },
    ]);
  });
});
