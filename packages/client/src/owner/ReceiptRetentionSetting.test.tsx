import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { ReceiptRetentionSetting } from "./ReceiptRetentionSetting.tsx";

const LABEL = "Days to keep receipt photos";
const MESSAGE = "Enter a whole number of days from 1 to 365";

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ReceiptRetentionSetting", () => {
  it("shows the number of days and saves the owner's new one", async () => {
    serve({
      "GET /api/payments/receipt-retention": json(200, { days: 30 }),
      "PATCH /api/payments/receipt-retention": json(200, { days: 60 }),
    });
    render(<ReceiptRetentionSetting />);

    const box = await screen.findByLabelText<HTMLInputElement>(LABEL);
    expect(box.value).toBe("30");
    fireEvent.change(box, { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect((await screen.findByRole("status")).textContent).toBe("Number of days saved.");
    expect(sent().at(-1)).toEqual({
      request: "PATCH /api/payments/receipt-retention",
      body: { days: 60 },
    });
  });

  it.each([[""], ["0"], ["1.5"], ["366"]])("refuses %j without sending it", async (typed) => {
    serve({ "GET /api/payments/receipt-retention": json(200, { days: 30 }) });
    render(<ReceiptRetentionSetting />);

    fireEvent.change(await screen.findByLabelText(LABEL), { target: { value: typed } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText(MESSAGE)).toBeDefined();
    expect(sent().filter(({ request }) => request.startsWith("PATCH"))).toEqual([]);
  });

  it("says what went wrong when the server refuses the number", async () => {
    serve({
      "GET /api/payments/receipt-retention": json(200, { days: 30 }),
      "PATCH /api/payments/receipt-retention": json(400, {
        error: "invalid_request",
        details: { fields: { days: [MESSAGE] } },
      }),
    });
    render(<ReceiptRetentionSetting />);

    fireEvent.click(await screen.findByRole("button", { name: "Save" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Check the number of days below.");
    expect(screen.getByText(MESSAGE)).toBeDefined();
  });
});
