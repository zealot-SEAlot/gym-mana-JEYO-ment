import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { RenewPage } from "./RenewPage.tsx";

const ANA = { id: 2, name: "Ana Cruz", expiresOn: "2026-09-30", status: "expiring_soon" };
const MONTHLY = {
  id: 1,
  name: "Monthly",
  priceCentavos: 80000,
  length: 1,
  lengthUnit: "month",
  retired: false,
};
const OLD = { ...MONTHLY, id: 3, name: "Old Promo", retired: true };
const WEEK = {
  ...MONTHLY,
  id: 4,
  name: "Week",
  priceCentavos: 25000,
  length: 7,
  lengthUnit: "day",
};

function show(path = "/desk/renew?member=2") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <RenewPage />
    </MemoryRouter>,
  );
}

const select = (name: string, value: string) => {
  fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("RenewPage", () => {
  it("offers only active plans, renews by GCash, and shows the new expiry (F3)", async () => {
    serve({
      "GET /api/members/2": json(200, ANA),
      "GET /api/plans": json(200, [MONTHLY, WEEK, OLD]),
      "POST /api/renewals": json(201, { renewalId: 9, expiresOn: "2026-10-30" }),
    });
    show();

    expect((await screen.findByText("Ana Cruz")).closest("p")?.textContent).toContain(
      "Expiring soon, expiry September 30, 2026",
    );
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Choose a plan",
      "Monthly, 1 month, ₱800.00",
      "Week, 7 days, ₱250.00",
      "Cash",
      "GCash",
      "Maya",
    ]);
    select("Plan", "1");
    select("Paid by", "gcash");
    fireEvent.change(screen.getByRole("textbox", { name: "Reference number" }), {
      target: { value: "1023 456 789" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Renew" }));

    expect((await screen.findByRole("status")).textContent).toBe(
      "Renewed. Ana Cruz is active through October 30, 2026.",
    );
    expect(sent()).toContainEqual({
      request: "POST /api/renewals",
      body: { memberId: 2, planId: 1, method: "gcash", referenceNumber: "1023 456 789" },
    });
  });

  it("names a missing plan and a missing reference number before sending anything", async () => {
    serve({ "GET /api/members/2": json(200, ANA), "GET /api/plans": json(200, [MONTHLY]) });
    show();
    await screen.findByText("Ana Cruz");

    select("Paid by", "maya");
    fireEvent.click(screen.getByRole("button", { name: "Renew" }));

    expect(await screen.findByText("Choose a plan", { selector: "p" })).toBeDefined();
    expect(
      screen.getByText("Type the reference number from the GCash or Maya receipt"),
    ).toBeDefined();
    expect(sent().map(({ request }) => request)).not.toContain("POST /api/renewals");
  });

  it("says when the reference number is already on file", async () => {
    serve({
      "GET /api/members/2": json(200, ANA),
      "GET /api/plans": json(200, [MONTHLY]),
      "POST /api/renewals": json(409, { error: "reference_on_file" }),
    });
    show();
    await screen.findByText("Ana Cruz");
    select("Plan", "1");
    select("Paid by", "gcash");
    fireEvent.change(screen.getByRole("textbox", { name: "Reference number" }), {
      target: { value: "AB12" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Renew" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "That reference number is already on file.",
    );
  });

  it("shows the server's field complaints, and a plan retired meanwhile", async () => {
    let answer = json(400, {
      error: "invalid_request",
      details: { fields: { planId: ["Choose a plan"] } },
    });
    serve({
      "GET /api/members/2": json(200, ANA),
      "GET /api/plans": json(200, [MONTHLY]),
      "POST /api/renewals": () => answer(),
    });
    show();
    await screen.findByText("Ana Cruz");
    select("Plan", "1");
    fireEvent.click(screen.getByRole("button", { name: "Renew" }));
    expect(await screen.findByText("Choose a plan", { selector: "p" })).toBeDefined();

    answer = json(409, { error: "plan_retired" });
    fireEvent.click(screen.getByRole("button", { name: "Renew" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "That plan was retired. Reload the page and choose another.",
    );
  });

  it("says there are no plans yet, and can't renew", async () => {
    serve({ "GET /api/members/2": json(200, ANA), "GET /api/plans": json(200, [OLD]) });
    show();

    expect(
      await screen.findByText("There are no plans yet. The owner adds them on the Plans screen."),
    ).toBeDefined();
    expect(screen.getByRole("button", { name: "Renew" })).toHaveProperty("disabled", true);
  });

  it("sends staff to the member list when no member was picked", () => {
    show("/desk/renew");

    expect(screen.getByRole("link", { name: "member list" }).getAttribute("href")).toBe(
      "/desk/members",
    );
    expect(sent()).toEqual([]);
  });

  it("says when the member doesn't exist", async () => {
    serve({
      "GET /api/members/2": json(404, { error: "member_not_found" }),
      "GET /api/plans": json(200, [MONTHLY]),
    });
    show();

    expect((await screen.findByRole("alert")).textContent).toBe("That member doesn't exist.");
  });
});
