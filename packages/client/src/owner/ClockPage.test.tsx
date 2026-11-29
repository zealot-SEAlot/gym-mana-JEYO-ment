import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { ClockPage } from "./ClockPage.tsx";

// 2:00 am UTC on November 30 is 10:00 am in Manila
const RIGHT = {
  now: "2026-11-30T02:00:00.000Z",
  latestEnteredAt: "2026-11-30T01:00:00.000Z",
  behind: false,
  confirmedAt: null,
};
// A power cut reset the clock to January 1, behind the record saved on November 30
const RESET = {
  now: "2026-01-01T00:00:00.000Z",
  latestEnteredAt: "2026-11-30T01:00:00.000Z",
  behind: true,
  confirmedAt: null,
};

// The owner's answer to "Is it really …?"
const confirmMock = vi.fn<(message?: string) => boolean>();

beforeEach(() => {
  fetchMock.mockReset();
  confirmMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("confirm", confirmMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ClockPage", () => {
  it("shows the PC's time in gym time and that saving works", async () => {
    serve({ "GET /api/clock": json(200, RIGHT) });
    render(<ClockPage />);

    expect((await screen.findByRole("status")).textContent).toContain("looks right");
    expect(screen.getByText(/Monday, November 30, 2026/)).toBeDefined();
  });

  it("warns when the clock is behind the last saved record", async () => {
    serve({ "GET /api/clock": json(200, RESET) });
    render(<ClockPage />);

    expect((await screen.findByRole("alert")).textContent).toContain("nothing new can be saved");
  });

  it("confirms the clock only after the owner reads the date again", async () => {
    serve({
      "GET /api/clock": json(200, RESET),
      "POST /api/clock/confirm": json(200, { ...RESET, behind: false, confirmedAt: RESET.now }),
    });
    render(<ClockPage />);
    const button = await screen.findByRole("button", { name: "The date and time are right" });

    confirmMock.mockReturnValueOnce(false);
    fireEvent.click(button);
    expect(sent().map((call) => call.request)).not.toContain("POST /api/clock/confirm");

    confirmMock.mockReturnValueOnce(true);
    fireEvent.click(button);
    expect((await screen.findByRole("status")).textContent).toContain("looks right");
    expect(screen.getByText(/Last confirmed/)).toBeDefined();
  });

  it("says what went wrong when the clock can't be read", async () => {
    serve({ "GET /api/clock": json(403, { error: "not_allowed" }) });
    render(<ClockPage />);

    expect(await screen.findByRole("alert")).toBeDefined();
  });
});
