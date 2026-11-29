import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { PlansPage } from "./PlansPage.tsx";

const MONTHLY = {
  id: 1,
  name: "Monthly",
  priceCentavos: 80050,
  length: 1,
  lengthUnit: "month",
  retired: false,
};

function type(field: HTMLElement, value: string): void {
  fireEvent.change(field, { target: { value } });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PlansPage", () => {
  it("lists plans and adds one, then shows it in the list", async () => {
    let list: object[] = [];
    serve({
      "GET /api/plans": () => json(200, list)(),
      "GET /api/plans/day-pass-price": json(200, { priceCentavos: 8000 }),
      "POST /api/plans": () => {
        list = [{ ...MONTHLY, id: 2, name: "3-Month", priceCentavos: 210000, length: 3 }];
        return json(201, list[0])();
      },
    });
    render(<PlansPage />);
    expect(await screen.findByText("No plans yet.")).toBeDefined();

    const form = screen.getByRole("form", { name: "Add a plan" });
    type(within(form).getByRole("textbox", { name: "Plan name" }), "3-Month");
    type(within(form).getByRole("textbox", { name: "Price in pesos" }), "2100");
    type(within(form).getByRole("spinbutton", { name: "Length" }), "3");
    fireEvent.click(within(form).getByRole("button", { name: "Add plan" }));

    expect((await within(form).findByRole("status")).textContent).toBe("Added 3-Month.");
    expect(await screen.findByText("3-Month, 3 months, ₱2,100.00")).toBeDefined();
    expect(sent()).toContainEqual({
      request: "POST /api/plans",
      body: { name: "3-Month", price: "2100", length: 3, lengthUnit: "month" },
    });
  });

  it("names wrong fields before sending, and a name already taken after", async () => {
    serve({
      "GET /api/plans": json(200, []),
      "GET /api/plans/day-pass-price": json(200, { priceCentavos: 8000 }),
      "POST /api/plans": json(409, { error: "name_taken" }),
    });
    render(<PlansPage />);
    const form = screen.getByRole("form", { name: "Add a plan" });

    type(within(form).getByRole("textbox", { name: "Price in pesos" }), "0");
    type(within(form).getByRole("spinbutton", { name: "Length" }), "");
    fireEvent.click(within(form).getByRole("button", { name: "Add plan" }));
    expect(within(form).getByText("Enter the plan's name")).toBeDefined();
    expect(within(form).getByText("The price must be more than ₱0")).toBeDefined();
    expect(within(form).getByText("Enter a whole number")).toBeDefined();

    type(within(form).getByRole("textbox", { name: "Plan name" }), "Monthly");
    type(within(form).getByRole("textbox", { name: "Price in pesos" }), "800");
    type(within(form).getByRole("spinbutton", { name: "Length" }), "1");
    fireEvent.click(within(form).getByRole("button", { name: "Add plan" }));
    expect((await within(form).findByRole("alert")).textContent).toBe(
      "An active plan already has that name.",
    );
  });

  it("edits a plan's price and retires it, starting from its saved values (R60)", async () => {
    let list = [MONTHLY];
    serve({
      "GET /api/plans": () => json(200, list)(),
      "GET /api/plans/day-pass-price": json(200, { priceCentavos: 8000 }),
      "PATCH /api/plans/1": () => {
        list = [{ ...MONTHLY, priceCentavos: 90000, retired: true }];
        return json(200, list[0])();
      },
    });
    render(<PlansPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Monthly" }));

    const form = screen.getByRole("form", { name: "Edit Monthly" });
    const price = within(form).getByRole("textbox", { name: "Price in pesos" });
    expect(price).toHaveProperty("value", "800.50");
    type(price, "900");
    fireEvent.click(within(form).getByRole("checkbox", { name: /Retired/ }));
    fireEvent.click(within(form).getByRole("button", { name: "Save Monthly" }));

    expect(await screen.findByText("Monthly, 1 month, ₱900.00 · Retired")).toBeDefined();
    expect(sent()).toContainEqual({
      request: "PATCH /api/plans/1",
      body: { name: "Monthly", price: "900", length: 1, lengthUnit: "month", retired: true },
    });
  });

  it("sets the day-pass price", async () => {
    serve({
      "GET /api/plans": json(200, []),
      "GET /api/plans/day-pass-price": json(200, { priceCentavos: 8000 }),
      "PATCH /api/plans/day-pass-price": json(200, { priceCentavos: 10000 }),
    });
    render(<PlansPage />);
    const form = screen.getByRole("form", { name: "Day-pass price" });
    const price = within(form).getByRole("textbox", { name: "Day-pass price in pesos" });
    expect(await within(form).findByText("Now ₱80.00.")).toBeDefined();
    expect(price).toHaveProperty("value", "80.00");

    type(price, "abc");
    fireEvent.click(within(form).getByRole("button", { name: "Save day-pass price" }));
    expect(within(form).getByText("Enter a price like 800 or 800.50")).toBeDefined();

    type(price, "100");
    fireEvent.click(within(form).getByRole("button", { name: "Save day-pass price" }));
    expect((await within(form).findByRole("status")).textContent).toBe(
      "The day pass now costs ₱100.00.",
    );
    expect(sent()).toContainEqual({
      request: "PATCH /api/plans/day-pass-price",
      body: { price: "100" },
    });
  });

  it("says when the gym PC can't be reached", async () => {
    serve({});
    render(<PlansPage />);

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.map((alert) => alert.textContent)).toContain(
      "Can't reach the gym PC. Check that it is on and that this device is on the gym Wi-Fi.",
    );
  });

  it("says when a save fails", async () => {
    serve({
      "GET /api/plans": json(200, []),
      "GET /api/plans/day-pass-price": json(200, { priceCentavos: 8000 }),
    });
    render(<PlansPage />);
    const form = screen.getByRole("form", { name: "Day-pass price" });
    await within(form).findByText("Now ₱80.00.");

    fireEvent.click(within(form).getByRole("button", { name: "Save day-pass price" }));
    expect((await within(form).findByRole("alert")).textContent).toContain(
      "Can't reach the gym PC.",
    );
  });
});
