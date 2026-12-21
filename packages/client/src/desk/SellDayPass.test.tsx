import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { SellDayPass } from "./SellDayPass.tsx";

const PRICE = { "GET /api/plans/day-pass-price": json(200, { priceCentavos: 8000 }) };
const SOLD = { id: 4, validOn: "2026-09-15", amountCentavos: 8000 };

function payBy(method: string): void {
  fireEvent.change(screen.getByRole("combobox", { name: "Paid by" }), {
    target: { value: method },
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SellDayPass", () => {
  it("shows the price, sells a cash pass, and shows its slip to print", async () => {
    serve({ ...PRICE, "POST /api/day-passes": json(201, SOLD) });
    render(<SellDayPass />);

    expect(await screen.findByText("Price: ₱80.00. Take the payment first.")).toBeDefined();
    // Cash needs no reference number
    expect(screen.queryByRole("textbox", { name: "Reference number" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sell day pass" }));

    expect((await screen.findByRole("status")).textContent).toBe("Day pass sold for ₱80.00.");
    expect(sent().at(-1)).toEqual({
      request: "POST /api/day-passes",
      body: { method: "cash", referenceNumber: null },
    });
    const qr = screen.getByRole("img", { name: "QR code for the day pass for 2026-09-15" });
    expect(qr.getAttribute("src")).toBe("/api/day-passes/4/qr.svg");
    const print = vi.fn();
    vi.stubGlobal("print", print);
    fireEvent.click(screen.getByRole("button", { name: "Print slip" }));
    expect(print).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Sell another day pass" }));
    expect(await screen.findByRole("button", { name: "Sell day pass" })).toBeDefined();
  });

  it("asks for the reference number of an e-wallet payment before sending anything", async () => {
    serve(PRICE);
    render(<SellDayPass />);
    await screen.findByText(/Price:/);

    payBy("gcash");
    fireEvent.click(screen.getByRole("button", { name: "Sell day pass" }));

    expect(await screen.findByText(/Type the reference number/)).toBeDefined();
    expect(sent()).toHaveLength(1);
  });

  it("refuses an e-wallet reference number already on file, on its own box", async () => {
    serve({ ...PRICE, "POST /api/day-passes": json(409, { error: "reference_on_file" }) });
    render(<SellDayPass />);
    await screen.findByText(/Price:/);

    payBy("maya");
    fireEvent.change(screen.getByRole("textbox", { name: "Reference number" }), {
      target: { value: "1023 456 789" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sell day pass" }));

    expect(await screen.findByText(/already on file/)).toBeDefined();
    expect(sent().at(-1)).toEqual({
      request: "POST /api/day-passes",
      body: { method: "maya", referenceNumber: "1023 456 789" },
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the server's field complaints, and says when the gym PC can't be reached", async () => {
    serve({
      ...PRICE,
      "POST /api/day-passes": json(400, {
        error: "invalid_request",
        details: { fields: { referenceNumber: ["Use only letters, digits, and spaces"] } },
      }),
    });
    const { unmount } = render(<SellDayPass />);
    await screen.findByText(/Price:/);
    payBy("gcash");
    fireEvent.change(screen.getByRole("textbox", { name: "Reference number" }), {
      target: { value: "1023" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sell day pass" }));
    expect(await screen.findByText("Use only letters, digits, and spaces")).toBeDefined();
    unmount();

    serve({});
    render(<SellDayPass />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Can't reach the gym PC/);
    expect(screen.getByRole("button", { name: "Sell day pass" }).hasAttribute("disabled")).toBe(
      true,
    );
  });
});

describe("SellDayPass receipt photo", () => {
  it("offers a receipt photo after a GCash pass, and none after a cash one", async () => {
    serve({ ...PRICE, "POST /api/day-passes": json(201, { ...SOLD, paymentId: 12 }) });
    render(<SellDayPass />);
    await screen.findByText(/Price:/);

    payBy("gcash");
    fireEvent.change(screen.getByRole("textbox", { name: "Reference number" }), {
      target: { value: "1023 456 789" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sell day pass" }));

    expect(await screen.findByRole("heading", { name: "Receipt photo (optional)" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Sell another day pass" }));
    await screen.findByText(/Price:/);
    fireEvent.click(screen.getByRole("button", { name: "Sell day pass" }));
    await screen.findByRole("button", { name: "Sell another day pass" });
    expect(screen.queryByRole("heading", { name: "Receipt photo (optional)" })).toBeNull();
  });
});
