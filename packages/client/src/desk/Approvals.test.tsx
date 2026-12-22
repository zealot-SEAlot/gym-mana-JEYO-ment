import type { WaitingRequest } from "@jeyos/shared";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, noContent, sent, serve } from "../test-server.ts";
import { Approvals } from "./Approvals.tsx";
import { WaitingRequestsContext } from "./waiting-requests.ts";

// 10:00 pm UTC is 6:00 am in Manila
const ANA: WaitingRequest = {
  id: 4,
  kind: "day_pass",
  method: "gcash",
  referenceNumber: "1023 456",
  requestedAt: "2026-11-29T22:00:00.000Z",
  expiresAt: "2026-11-29T22:15:00.000Z",
};

function show(waiting: WaitingRequest[] | null) {
  render(
    <WaitingRequestsContext value={waiting}>
      <Approvals />
    </WaitingRequestsContext>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Approvals", () => {
  it("says when nothing is waiting", () => {
    show([]);
    expect(screen.getByText("Nothing is waiting for approval.")).toBeDefined();
  });

  it("shows the request with its receipt, and approves it", async () => {
    serve({ "POST /api/approvals/4/approve": noContent });
    show([ANA]);
    const request = within(screen.getByRole("listitem"));
    expect(request.getByText("GCash")).toBeDefined();
    expect(request.getByText("1023 456")).toBeDefined();
    expect(request.getByText(/^6:00.AM, expires at 6:15.AM$/)).toBeDefined();
    expect(request.getByRole("link").getAttribute("href")).toBe("/api/approvals/4/receipt");

    fireEvent.click(request.getByRole("button", { name: "Payment received, approve" }));

    expect((await screen.findByRole("status")).textContent).toMatch(/^Approved\./);
  });

  it("needs a reason to reject, then sends it", async () => {
    serve({ "POST /api/approvals/4/reject": noContent });
    show([ANA]);

    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(screen.getByText("Say why, so the walk-in knows what to do")).toBeDefined();
    expect(sent()).toEqual([]);

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "No payment arrived" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));

    expect((await screen.findByRole("status")).textContent).toMatch(/^Rejected\./);
    expect(sent()).toEqual([
      { request: "POST /api/approvals/4/reject", body: { reason: "No payment arrived" } },
    ]);
  });

  it.each([
    ["request_already_answered", /Another desk already answered/],
    ["request_expired", /expired/],
    ["reference_on_file", /already on another payment/],
  ])("explains %s", async (error, words) => {
    serve({ "POST /api/approvals/4/approve": json(409, { error }) });
    show([ANA]);

    fireEvent.click(screen.getByRole("button", { name: "Payment received, approve" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(words);
  });
});
