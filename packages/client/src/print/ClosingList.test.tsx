import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, serve } from "../test-server.ts";
import { ClosingList, ClosingPrompt } from "./ClosingList.tsx";

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ClosingList", () => {
  it("lists the members who may go in, with their expiry, and prints (R45)", async () => {
    serve({
      "GET /api/outage/closing-list": json(200, {
        day: "2026-09-15",
        members: [
          { id: 2, name: "Ana Cruz", expiresOn: "2026-09-18", status: "expiring_soon" },
          { id: 1, name: "Carla Reyes", expiresOn: "2026-10-30", status: "active" },
        ],
      }),
    });
    const print = vi.fn();
    vi.stubGlobal("print", print);
    render(<ClosingList />);

    expect(
      (await screen.findByRole("heading", { name: /members as of September 15, 2026/ }))
        .textContent,
    ).toContain("Jeyo's Hardhit Fitness Center");
    expect(screen.getAllByRole("row").map((row) => row.textContent)).toEqual([
      "NameActive throughStatus",
      "Ana CruzSeptember 18, 2026Expiring soon",
      "Carla ReyesOctober 30, 2026Active",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Print list" }));
    expect(print).toHaveBeenCalledOnce();
  });
});

describe("ClosingPrompt", () => {
  function show(manilaNow: string) {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(`${manilaNow}+08:00`));
    serve({ "GET /api/outage/closing-time": json(200, { closingTime: "21:00" }) });
    render(
      <MemoryRouter>
        <ClosingPrompt />
      </MemoryRouter>,
    );
  }

  it("asks for the list from the closing time, until staff say not now", async () => {
    show("2026-09-15T20:59:30");
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole("status")).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByRole("link", { name: "Print the member list" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
