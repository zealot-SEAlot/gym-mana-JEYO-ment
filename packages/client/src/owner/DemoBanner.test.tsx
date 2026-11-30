import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, serve } from "../test-server.ts";
import { DemoBanner } from "./DemoBanner.tsx";

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DemoBanner", () => {
  it("says insights show sample history while demo mode is on (R33)", async () => {
    serve({ "GET /api/insights/demo-mode": json(200, { demo: true }) });
    render(<DemoBanner />);

    expect((await screen.findByRole("note")).textContent).toContain(
      "Demo mode: Insights show sample history",
    );
    // An automatic request, so it never keeps an idle session alive (R52)
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers["X-User-Action"]).toBeUndefined();
  });

  it("shows nothing while demo mode is off, or when the gym PC can't be reached", async () => {
    serve({ "GET /api/insights/demo-mode": json(200, { demo: false }) });
    const { unmount } = render(<DemoBanner />);
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole("note")).toBeNull();
    unmount();

    serve({});
    render(<DemoBanner />);
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole("note")).toBeNull();
  });
});
