import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { SalePage } from "./SalePage.tsx";
import type { Catalog, Product } from "./SalePage.tsx";

const DRINK: Product = {
  id: 1,
  name: "Energy drink",
  kind: "sealed",
  priceCentavos: 4500,
  stockCount: 6,
  lowStockLevel: 5,
  takesAddOns: false,
  needsMember: false,
};
const MENU = { kind: "menu", stockCount: null, lowStockLevel: null } as const;
const SHAKE: Product = {
  ...DRINK,
  ...MENU,
  id: 2,
  name: "Protein shake",
  priceCentavos: 12000,
  takesAddOns: true,
};
const COACHING: Product = {
  ...DRINK,
  ...MENU,
  id: 3,
  name: "Coaching session",
  priceCentavos: 30000,
  needsMember: true,
};
const CATALOG: Catalog = {
  products: [COACHING, DRINK, SHAKE],
  addOns: [
    { id: 7, name: "Banana", priceCentavos: 1500 },
    { id: 8, name: "Egg", priceCentavos: 1250 },
  ],
};

const tap = (name: RegExp | string) => {
  fireEvent.click(screen.getByRole("button", { name }));
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SalePage", () => {
  it("shows each item with its price and its stock warning (R23)", async () => {
    serve({
      "GET /api/sales/catalog": json(200, {
        ...CATALOG,
        products: [
          DRINK,
          { ...DRINK, id: 4, name: "Water", stockCount: 5 },
          { ...DRINK, id: 5, name: "Whey tub", stockCount: 0 },
        ],
      }),
    });
    render(<SalePage />);

    expect((await screen.findByRole("button", { name: /Energy drink/ })).textContent).toBe(
      "Energy drink ₱45.00 · 6 in stock",
    );
    expect(screen.getByRole("button", { name: /Water/ }).textContent).toContain(
      "Low stock: 5 left",
    );
    expect(screen.getByRole("button", { name: /Whey tub/ }).textContent).toContain(
      "Out of stock (0)",
    );
  });

  it("rings up a shake with banana and egg and an energy drink by GCash, then shows the low-stock warning (F4, AE6)", async () => {
    serve({
      "GET /api/sales/catalog": json(200, CATALOG),
      "POST /api/sales": json(201, {
        saleId: 1,
        totalCentavos: 19250,
        stock: [{ productId: 1, name: "Energy drink", stockCount: 5, warning: "low_stock" }],
      }),
    });
    render(<SalePage />);

    fireEvent.click(await screen.findByRole("button", { name: /Protein shake/ }));
    const addOns = screen.getByRole("group", { name: "Add-ons for Protein shake" });
    fireEvent.click(within(addOns).getByRole("button", { name: "Banana ₱15.00" }));
    fireEvent.click(within(addOns).getByRole("button", { name: "Egg ₱12.50" }));
    tap(/^Energy drink/);
    expect(screen.getByText("Total ₱192.50")).toBeDefined();
    fireEvent.click(screen.getByRole("radio", { name: "GCash" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Reference number" }), {
      target: { value: "1023 456" },
    });
    tap("Record sale");

    expect(await screen.findByText("Energy drink: Low stock: 5 left")).toBeDefined();
    expect(screen.getByRole("status").textContent).toContain("Sold for ₱192.50.");
    expect(sent()[1]).toEqual({
      request: "POST /api/sales",
      body: {
        method: "gcash",
        referenceNumber: "1023 456",
        lines: [
          { productId: 2, quantity: 1, addOnIds: [7, 8], memberId: null },
          { productId: 1, quantity: 1, addOnIds: [], memberId: null },
        ],
      },
    });
    // The sale is cleared and the counts are read again
    expect(screen.getByText("Tap an item to add it.")).toBeDefined();
    expect(sent()[2]?.request).toBe("GET /api/sales/catalog");
  });

  it("adds one more when the same drink is tapped again, and changes or removes a line", async () => {
    serve({ "GET /api/sales/catalog": json(200, CATALOG) });
    render(<SalePage />);

    fireEvent.click(await screen.findByRole("button", { name: /Energy drink/ }));
    tap(/^Energy drink/);
    expect(screen.getByText("2 × Energy drink")).toBeDefined();
    tap("One more Energy drink");
    tap("One fewer Energy drink");
    expect(screen.getByText("Total ₱90.00")).toBeDefined();
    tap("Remove Energy drink");

    expect(screen.getByRole("button", { name: "Record sale" })).toHaveProperty("disabled", true);
  });

  it("asks for the reference number before sending an e-wallet sale", async () => {
    serve({ "GET /api/sales/catalog": json(200, CATALOG) });
    render(<SalePage />);

    fireEvent.click(await screen.findByRole("button", { name: /Energy drink/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Maya" }));
    tap("Record sale");

    expect(
      screen.getByText("Type the reference number from the GCash or Maya receipt"),
    ).toBeDefined();
    expect(sent()).toHaveLength(1);
  });

  it("picks the coaching member by name, showing each status, and sends the picked id (R24)", async () => {
    serve({
      "GET /api/sales/catalog": json(200, CATALOG),
      "GET /api/members?name=ana": json(200, [
        { id: 42, name: "Ana Cruz", hasPhoto: false, expiresOn: "2026-12-30", status: "active" },
        { id: 43, name: "Ana Reyes", hasPhoto: false, expiresOn: "2026-10-01", status: "expired" },
      ]),
      "POST /api/sales": json(201, { saleId: 1, totalCentavos: 30000, stock: [] }),
    });
    render(<SalePage />);

    fireEvent.click(await screen.findByRole("button", { name: /^Coaching session/ }));
    const picker = within(screen.getByRole("search", { name: "Member for Coaching session" }));
    fireEvent.change(picker.getByRole("textbox", { name: "Member name for Coaching session" }), {
      target: { value: "ana" },
    });
    // Enter searches, instead of recording the sale
    fireEvent.keyDown(picker.getByRole("textbox", { name: "Member name for Coaching session" }), {
      key: "Enter",
    });
    const found = within(
      await screen.findByRole("list", { name: "Members found for Coaching session" }),
    );
    expect(found.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Ana Cruz · Active",
      "Ana Reyes · Expired",
    ]);
    fireEvent.click(found.getByRole("button", { name: "Ana Cruz · Active" }));

    expect(screen.getByText(/For Ana Cruz/)).toBeDefined();
    expect(sent().map(({ request }) => request)).not.toContain("POST /api/sales");
    tap("Record sale");

    expect(await screen.findByText("Sold for ₱300.00.")).toBeDefined();
    expect(sent().find(({ request }) => request === "POST /api/sales")?.body).toMatchObject({
      lines: [{ productId: 3, memberId: 42 }],
    });
  });

  it("lets staff change the picked member, and says when nobody has the name", async () => {
    serve({
      "GET /api/sales/catalog": json(200, CATALOG),
      "GET /api/members?name=ana": json(200, [
        { id: 42, name: "Ana Cruz", hasPhoto: false, expiresOn: "2026-12-30", status: "active" },
      ]),
      "GET /api/members?name=zed": json(200, []),
    });
    render(<SalePage />);

    fireEvent.click(await screen.findByRole("button", { name: /^Coaching session/ }));
    const box = () => screen.getByRole("textbox", { name: "Member name for Coaching session" });
    fireEvent.change(box(), { target: { value: "ana" } });
    tap("Find member for Coaching session");
    fireEvent.click(await screen.findByRole("button", { name: "Ana Cruz · Active" }));
    tap("Change member for Coaching session");

    fireEvent.change(box(), { target: { value: "zed" } });
    tap("Find member for Coaching session");
    expect(await screen.findByText("No member has that name.")).toBeDefined();
  });

  it("says when no member was picked for a coaching session", async () => {
    serve({
      "GET /api/sales/catalog": json(200, CATALOG),
      "POST /api/sales": json(422, { error: "member_required" }),
    });
    render(<SalePage />);

    fireEvent.click(await screen.findByRole("button", { name: /^Coaching session/ }));
    tap("Record sale");

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Pick the member for each coaching session.",
    );
    expect(sent()[1]?.body).toMatchObject({ lines: [{ productId: 3, memberId: null }] });
  });

  it("says when the member search can't reach the gym PC", async () => {
    serve({ "GET /api/sales/catalog": json(200, CATALOG) });
    render(<SalePage />);

    fireEvent.click(await screen.findByRole("button", { name: /^Coaching session/ }));
    tap("Find member for Coaching session");

    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the gym PC.");
  });

  it("says when the items can't be loaded", async () => {
    serve({});
    render(<SalePage />);

    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the gym PC.");
  });
});
