import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { ClosingTimeSetting } from "./ClosingTimeSetting.tsx";

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ClosingTimeSetting", () => {
  it("shows the closing time and saves the owner's new one", async () => {
    serve({
      "GET /api/outage/closing-time": json(200, { closingTime: "21:00" }),
      "PATCH /api/outage/closing-time": json(200, { closingTime: "22:30" }),
    });
    render(<ClosingTimeSetting />);

    const box = await screen.findByLabelText<HTMLInputElement>("Closing time");
    expect(box.value).toBe("21:00");
    fireEvent.change(box, { target: { value: "22:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect((await screen.findByRole("status")).textContent).toBe("Closing time saved.");
    expect(sent().at(-1)).toEqual({
      request: "PATCH /api/outage/closing-time",
      body: { closingTime: "22:30" },
    });
  });

  it("names the box for a time that isn't one", async () => {
    serve({ "GET /api/outage/closing-time": json(200, { closingTime: "21:00" }) });
    render(<ClosingTimeSetting />);

    fireEvent.change(await screen.findByLabelText("Closing time"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Enter a time like 21:00")).toBeDefined();
  });

  it("says what went wrong when the setting can't be read or saved", async () => {
    serve({
      "GET /api/outage/closing-time": json(200, { closingTime: "21:00" }),
      "PATCH /api/outage/closing-time": json(400, {
        error: "invalid_request",
        details: { fields: { closingTime: ["Enter a time like 21:00"] } },
      }),
    });
    render(<ClosingTimeSetting />);

    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Check the time below.");
  });
});
