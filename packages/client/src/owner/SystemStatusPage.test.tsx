import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { SystemStatusPage } from "./SystemStatusPage.tsx";

// 2 AM UTC is 10 AM in Manila
const FINE = {
  appVersion: "0.1.0",
  schemaVersion: { gym: 5, localOnly: 2 },
  clock: {
    now: "2026-11-30T02:00:00.000Z",
    latestEnteredAt: "2026-11-30T01:55:00.000Z",
    behind: false,
    confirmedAt: null,
  },
  certificateExpiresAt: "2028-12-03T02:00:00.000Z",
  dataFolder: { path: "C:\\JeyosData", syncedFolder: null },
  lastUpdateCopy: {
    takenAt: "2026-11-29T13:00:00.000Z",
    release: "0.0.9",
    upgraded: true,
    confirmedAt: null,
  },
  backup: { setUp: false, replicatedAt: null, stale: false },
  members: { active: 120, expiring_soon: 8, expired: 45 },
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SystemStatusPage (U20)", () => {
  it("shows every status field, in gym time, with no warning when all is well", async () => {
    serve({ "GET /api/system-status": json(200, FINE) });
    render(<SystemStatusPage />);

    const text = (await screen.findByText("0.1.0")).closest("dl")?.textContent ?? "";
    expect(text).toContain("Gym database 5, local-only file 2");
    expect(text).toContain("The PC reads Nov 30, 2026, 10:00");
    expect(text).toContain("That is fine.");
    expect(text).toContain("Dec 3, 2028");
    expect(text).toContain("C:\\JeyosData");
    expect(text).toContain("Nov 29, 2026, 9:00");
    expect(text).toContain("taken by release 0.0.9. The update passed and waits to be confirmed.");
    expect(text).toContain("Not set up");
    expect(text).toContain("Active 120, Expiring soon 8, Expired 45");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("warns about a data folder inside OneDrive, a clock behind, and a certificate about to expire", async () => {
    serve({
      "GET /api/system-status": json(200, {
        ...FINE,
        dataFolder: { path: "C:\\Users\\Jeyo\\OneDrive\\JeyosData", syncedFolder: "OneDrive" },
        clock: { ...FINE.clock, behind: true, confirmedAt: "2026-11-01T02:00:00.000Z" },
        certificateExpiresAt: "2026-12-15T02:00:00.000Z",
        lastUpdateCopy: { ...FINE.lastUpdateCopy, confirmedAt: "2026-11-29T14:00:00.000Z" },
      }),
    });
    render(<SystemStatusPage />);

    const warnings = (await screen.findAllByRole("alert")).map((alert) => alert.textContent);
    expect(warnings).toEqual([
      expect.stringContaining("The data folder is inside OneDrive."),
      expect.stringContaining("Fix the clock on the Clock screen."),
      "The certificate stops working on Dec 15, 2026. Renew it now.",
    ]);
    expect(screen.getByText(/Last confirmed Nov 1, 2026/)).toBeDefined();
    expect(
      screen.getByText(/Confirmed Nov 29, 2026, 10:00 .M; deleted 14 days later\./),
    ).toBeDefined();
  });

  it("warns when the certificate can't be read, and when no update has run", async () => {
    serve({
      "GET /api/system-status": json(200, {
        ...FINE,
        certificateExpiresAt: null,
        lastUpdateCopy: null,
      }),
    });
    render(<SystemStatusPage />);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "The certificate file can't be read.",
    );
    expect(screen.getByText("None yet")).toBeDefined();
    expect(screen.getByText("Can't read the certificate")).toBeDefined();
  });

  it("shows the last cloud backup upload in gym time, with no warning while it is recent (U16)", async () => {
    serve({
      "GET /api/system-status": json(200, {
        ...FINE,
        backup: { setUp: true, replicatedAt: "2026-11-30T01:55:00.000Z", stale: false },
      }),
    });
    render(<SystemStatusPage />);

    expect(await screen.findByText(/^Nov 30, 2026, 9:55/)).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("warns when the cloud backup has not uploaded for a day (U16)", async () => {
    serve({
      "GET /api/system-status": json(200, {
        ...FINE,
        backup: { setUp: true, replicatedAt: "2026-11-29T01:00:00.000Z", stale: true },
      }),
    });
    render(<SystemStatusPage />);

    const warning = (await screen.findByRole("alert")).textContent;
    expect(warning).toContain("The cloud backup has not uploaded since Nov 29, 2026, 9:00");
    expect(warning).toContain("over a day ago. Check the internet and the backup service");
  });

  it("warns when the cloud backup is set up but has not uploaded anything yet (U16)", async () => {
    serve({
      "GET /api/system-status": json(200, {
        ...FINE,
        backup: { setUp: true, replicatedAt: null, stale: false },
      }),
    });
    render(<SystemStatusPage />);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "The cloud backup has not uploaded anything yet.",
    );
    expect(screen.getByText("No upload yet")).toBeDefined();
  });

  it("says when the status can't be loaded, and loads it again on Refresh", async () => {
    serve({});
    render(<SystemStatusPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the gym PC.");

    serve({
      "GET /api/system-status": json(200, {
        ...FINE,
        lastUpdateCopy: { ...FINE.lastUpdateCopy, upgraded: false },
      }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    expect(await screen.findByText(/The update has not passed\./)).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sent().map((request) => request.request)).toEqual([
      "GET /api/system-status",
      "GET /api/system-status",
    ]);
  });
});
