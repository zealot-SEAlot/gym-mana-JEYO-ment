import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SignedInContext } from "../auth/signed-in.ts";
import { fetchMock, json, serve } from "../test-server.ts";
import { DailyReportPage } from "./DailyReportPage.tsx";
import type { DailyReport } from "./DailyReportPage.tsx";

// Stored times are UTC; 02:00 UTC is 10:00 AM in Manila
const utc = (manilaTime: string) => new Date(`2026-09-15T${manilaTime}+08:00`).toISOString();

const EMPTY: DailyReport = {
  manilaDate: "2026-09-15",
  closingTime: "21:00",
  changedAfterClosing: false,
  lateChanges: [],
  takings: { cashCentavos: 0, eWalletCentavos: 0, totalCentavos: 0 },
  income: { membershipCentavos: 0, dayPassCentavos: 0, salesCentavos: 0 },
  renewals: [],
  sales: [],
  checkInCounts: { total: 0, members: 0, walkIns: 0, atDoor: 0, atDesk: 0, overrides: 0 },
  deskCheckIns: [],
  walkIns: [],
  eWalletPayments: [],
  afterOutage: [],
  refusedBackEntries: [],
  possibleDoublePayments: [],
  expiringSoon: [],
  lowStock: [],
};

const RENEWAL = {
  amountCentavos: 80000,
  method: "gcash",
  referenceNumber: "1023 456 789",
  occurredAt: utc("11:00:00"),
  entryMode: "normal",
  enteredByName: "Lee",
} as const;

const BUSY: DailyReport = {
  ...EMPTY,
  takings: { cashCentavos: 18000, eWalletCentavos: 80000, totalCentavos: 98000 },
  income: { membershipCentavos: 80000, dayPassCentavos: 8000, salesCentavos: 10000 },
  renewals: [{ ...RENEWAL, renewalId: 1, planName: "Monthly", name: "Ana Cruz" }],
  sales: [{ productId: 1, name: "Energy drink", quantity: 1, totalCentavos: 10000 }],
  checkInCounts: { total: 3, members: 2, walkIns: 1, atDoor: 1, atDesk: 1, overrides: 1 },
  deskCheckIns: [
    {
      checkInId: 2,
      kind: "override",
      memberId: 7,
      dayPassId: null,
      occurredAt: utc("18:01:00"),
      entryMode: "normal",
      enteredByName: "Lee",
      overriddenReason: "already_used_today",
      name: "Ana Cruz",
    },
    {
      checkInId: 3,
      kind: "scan_using",
      memberId: 8,
      dayPassId: null,
      occurredAt: utc("14:10:00"),
      entryMode: "after_outage",
      enteredByName: "Lee",
      overriddenReason: null,
      // Erased since (R62)
      name: null,
    },
  ],
  walkIns: [
    {
      dayPassId: 4,
      amountCentavos: 8000,
      method: "cash",
      referenceNumber: null,
      occurredAt: utc("12:00:00"),
      entryMode: "normal",
      enteredByName: "Lee",
      enteredDoorAt: utc("12:05:00"),
      readmissions: [{ occurredAt: utc("16:00:00"), enteredByName: "Lee" }],
    },
  ],
  eWalletPayments: [{ ...RENEWAL, id: 2, kind: "membership", hasReceipt: true }],
  afterOutage: [
    {
      record: "check_in",
      id: 3,
      occurredAt: utc("14:10:00"),
      enteredAt: utc("17:00:00"),
      enteredByName: "Lee",
    },
  ],
  expiringSoon: [{ memberId: 7, expiresOn: "2026-09-20", name: "Ana Cruz" }],
  lowStock: [{ productId: 1, name: "Energy drink", stockCount: 5, warning: "low_stock" }],
};

// One part of the report, by its title
const part = (name: string) =>
  within(screen.getByText(name, { selector: "summary" }).closest("details")!);
const rowsOf = (name: string) =>
  part(name)
    .getAllByRole("listitem")
    .map((row) => row.textContent);

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(utc("20:00:00")));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("DailyReportPage", () => {
  it("shows today's takings, income, visits, and each list the owner checks (R28)", async () => {
    serve({ "GET /api/reports/daily?date=2026-09-15": json(200, BUSY) });
    render(<DailyReportPage />);

    expect(
      await screen.findByRole("heading", { name: "Daily report, September 15, 2026" }),
    ).toBeDefined();
    expect(part("Takings").getByText("₱180.00")).toBeDefined();
    expect(part("Takings").getByText("₱800.00")).toBeDefined();
    expect(part("Income").getByText("₱80.00")).toBeDefined();
    expect(rowsOf("E-wallet payments")).toEqual([
      "11:00 AM Renewal, ₱800.00, GCash ref 1023 456 789, by Lee Receipt",
    ]);
    // The receipt photo opens from the report for the owner's closing check (R64)
    expect(screen.getByRole("link", { name: "Receipt" }).getAttribute("href")).toBe(
      "/api/payments/2/receipt",
    );
    expect(rowsOf("Desk check-ins")).toEqual([
      "6:01 PM Ana Cruz, by Lee, let in anyway after: Already used today.",
      "2:10 PM Erased member, by Lee (entered after an outage)",
    ]);
    expect(rowsOf("Walk-ins")).toEqual([
      "12:00 PM Day pass 4, ₱80.00, Cash, sold by Lee. Went in at 12:05 PM. Let back in at 4:00 PM by Lee.",
    ]);
    expect(rowsOf("Entered after an outage")).toEqual([
      "Check-in at 2:10 PM, typed in by Lee on September 15, 2026 at 5:00 PM",
    ]);
    expect(rowsOf("Expiring soon")).toEqual(["Ana Cruz, active through September 20, 2026"]);
    expect(rowsOf("Low stock")).toEqual(["Energy drink: Low stock: 5 left"]);
    expect(screen.queryByText(/Changed after closing/)).toBeNull();
  });

  it("marks a day changed after closing and lists what changed (R61)", async () => {
    serve({
      "GET /api/reports/daily?date=2026-09-15": json(200, {
        ...EMPTY,
        changedAfterClosing: true,
        lateChanges: [
          {
            id: 9,
            tableName: "sales",
            rowId: 1,
            action: "void",
            accountName: "Jeyo",
            actedAt: new Date("2026-09-16T08:00:00+08:00").toISOString(),
            reason: "Customer returned it",
          },
        ],
      }),
    });
    render(<DailyReportPage />);

    expect(await screen.findByText("Changed after closing.")).toBeDefined();
    expect(
      screen.getByText(
        "Sale voided by Jeyo on September 16, 2026 at 8:00 AM: Customer returned it",
      ),
    ).toBeDefined();
  });

  it("lists refused paper records with why, and paper renewals that may have been paid twice (U13)", async () => {
    serve({
      "GET /api/reports/daily?date=2026-09-15": json(200, {
        ...EMPTY,
        refusedBackEntries: [
          {
            id: 4,
            tableName: "check_ins",
            rowId: null,
            action: "back_entry_refused",
            accountName: "Lee",
            actedAt: utc("09:00"),
            reason: "already_used_today",
          },
        ],
        possibleDoublePayments: [
          {
            renewalId: 2,
            memberId: 1,
            name: "Ana Reyes",
            occurredAt: utc("17:00"),
            laterRenewalId: 3,
            laterOccurredAt: new Date("2026-09-16T08:00:00+08:00").toISOString(),
          },
        ],
      }),
    });
    render(<DailyReportPage />);

    expect(await screen.findByText(/Already used today\./)).toBeDefined();
    expect(
      screen.getByText(
        "Ana Reyes: paper renewal at 5:00 PM, already renewed for September 16, 2026",
      ),
    ).toBeDefined();
  });

  it("opens another day's report", async () => {
    serve({
      "GET /api/reports/daily?date=2026-09-15": json(200, EMPTY),
      "GET /api/reports/daily?date=2026-09-14": json(200, {
        ...EMPTY,
        manilaDate: "2026-09-14",
      }),
    });
    render(<DailyReportPage />);
    await screen.findByText("No e-wallet payments.");

    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-09-14" } });

    expect(
      await screen.findByRole("heading", { name: "Daily report, September 14, 2026" }),
    ).toBeDefined();
  });

  it("opens every part before printing, so none is left out of the printout", async () => {
    serve({ "GET /api/reports/daily?date=2026-09-15": json(200, EMPTY) });
    const print = vi.fn();
    vi.stubGlobal("print", print);
    render(<DailyReportPage />);
    await screen.findByText("No sales.");
    const takings = screen.getByText("Takings").closest("details")!;
    takings.open = false;

    fireEvent.click(screen.getByRole("button", { name: "Print report" }));

    expect(takings.open).toBe(true);
    expect(print).toHaveBeenCalledOnce();
  });

  it("links the owner, and not staff, to the corrections for that day (U12)", async () => {
    serve({ "GET /api/reports/daily?date=2026-09-15": json(200, EMPTY) });
    const as = (role: "owner" | "staff") =>
      render(
        <MemoryRouter>
          <SignedInContext value={{ displayName: "Someone", role }}>
            <DailyReportPage />
          </SignedInContext>
        </MemoryRouter>,
      );

    as("staff");
    await screen.findByText("No sales.");
    expect(screen.queryByRole("link")).toBeNull();
    cleanup();

    as("owner");
    expect(
      (
        await screen.findByRole("link", { name: "Correct or void a record from this day" })
      ).getAttribute("href"),
    ).toBe("/owner/corrections?date=2026-09-15");
  });

  it("says when the gym PC can't be reached", async () => {
    serve({});
    render(<DailyReportPage />);

    expect((await screen.findByRole("alert")).textContent).toMatch(/reach the gym PC/);
  });
});
