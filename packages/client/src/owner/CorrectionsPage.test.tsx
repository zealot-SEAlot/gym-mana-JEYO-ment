import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, noContent, sent, serve } from "../test-server.ts";
import { CorrectionsPage } from "./CorrectionsPage.tsx";
import type { CorrectionsDay } from "./CorrectionsPage.tsx";

// Stored times are UTC; 02:00 UTC is 10:00 AM in Manila
const utc = (manilaTime: string) => new Date(`2026-09-15T${manilaTime}+08:00`).toISOString();
const DAY_URL = "GET /api/corrections?date=2026-09-15";

const ENTERED = { voided: false, enteredByName: "Lee" } as const;
const DAY: CorrectionsDay = {
  manilaDate: "2026-09-15",
  payments: [
    {
      ...ENTERED,
      id: 1,
      occurredAt: utc("09:00:00"),
      kind: "membership",
      amountCentavos: 80000,
      method: "cash",
      referenceNumber: null,
      memberId: 7,
      name: "Ana Cruz",
    },
    {
      ...ENTERED,
      id: 2,
      occurredAt: utc("10:00:00"),
      kind: "sale",
      amountCentavos: 10000,
      method: "cash",
      referenceNumber: null,
      memberId: null,
      name: null,
      voided: true,
      enteredByName: "Mia",
    },
  ],
  sales: [
    {
      ...ENTERED,
      id: 3,
      occurredAt: utc("10:00:00"),
      items: "Energy drink × 1",
      totalCentavos: 10000,
      memberId: null,
      name: null,
      voided: true,
      enteredByName: "Mia",
    },
  ],
  checkIns: [
    {
      id: 4,
      occurredAt: utc("07:00:00"),
      voided: false,
      enteredByName: null,
      kind: "scan_using",
      source: "door",
      memberId: 8,
      // Erased since (R62)
      name: null,
      dayPassId: null,
    },
  ],
  dayPasses: [],
  restocks: [
    {
      id: 5,
      occurredAt: utc("12:00:00"),
      voided: false,
      enteredByName: "Jeyo",
      name: "Energy drink",
      quantity: 10,
      amountPaidCentavos: 50000,
    },
  ],
  carriedOverExpiries: [],
};

// One group of records, by its title
const group = (name: string) =>
  within(screen.getByText(name, { selector: "summary" }).closest("details")!);
const rowsOf = (name: string) =>
  group(name)
    .queryAllByRole("listitem")
    .map((row) => row.textContent);

function open(path = "/owner/corrections") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <CorrectionsPage />
    </MemoryRouter>,
  );
}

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

describe("CorrectionsPage", () => {
  it("lists today's records by type, with voided ones marked (U12 step 5)", async () => {
    serve({ [DAY_URL]: json(200, DAY) });
    open();

    expect(
      await screen.findByRole("heading", { name: "Corrections, September 15, 2026" }),
    ).toBeDefined();
    expect(rowsOf("Payments")).toEqual([
      "9:00 AM Renewal, ₱800.00, Cash, Ana Cruz, by Lee VoidChange how it was paid",
      "10:00 AM Sale, ₱100.00, Cash, by Mia (voided)",
    ]);
    expect(rowsOf("Sales")).toEqual(["10:00 AM Energy drink × 1, ₱100.00, by Mia (voided)"]);
    expect(rowsOf("Check-ins")).toEqual([
      "7:00 AM Erased member, at the door, by the door tablet Void",
    ]);
    expect(rowsOf("Restocks")).toEqual(["12:00 PM Energy drink + 10, paid ₱500.00, by Jeyo Void"]);
    expect(group("Day passes").getByText("No day passes on this day.")).toBeDefined();
  });

  it("opens the day the daily report links to", async () => {
    serve({
      "GET /api/corrections?date=2026-09-14": json(200, { ...DAY, manilaDate: "2026-09-14" }),
    });
    open("/owner/corrections?date=2026-09-14");

    expect(
      await screen.findByRole("heading", { name: "Corrections, September 14, 2026" }),
    ).toBeDefined();
  });

  it("searches by member name and by who entered the record", async () => {
    serve({ [DAY_URL]: json(200, DAY) });
    open();
    await screen.findByText(/Ana Cruz/);

    fireEvent.change(screen.getByLabelText("Member name"), { target: { value: "ana" } });
    expect(rowsOf("Payments")).toHaveLength(1);
    expect(rowsOf("Restocks")).toEqual([]);

    fireEvent.change(screen.getByLabelText("Member name"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Entered by"), { target: { value: "Mia" } });
    expect(rowsOf("Payments")).toEqual(["10:00 AM Sale, ₱100.00, Cash, by Mia (voided)"]);
    expect(rowsOf("Check-ins")).toEqual([]);
  });

  it("voids a record with a reason, then shows the day again", async () => {
    let voided = false;
    serve({
      [DAY_URL]: () =>
        json(200, {
          ...DAY,
          restocks: [{ ...DAY.restocks[0], voided }],
        })(),
      "POST /api/corrections/restocks/5/void": () => {
        voided = true;
        return noContent();
      },
    });
    open();
    await screen.findByText(/Energy drink \+ 10/);
    fireEvent.click(group("Restocks").getByRole("button", { name: "Void" }));

    // A reason is needed before anything is sent
    fireEvent.click(screen.getByRole("button", { name: "Void record" }));
    expect(screen.getByText("Say why, like: rang up twice")).toBeDefined();

    fireEvent.change(screen.getByLabelText("Why void it"), { target: { value: "Typed 10 for 1" } });
    fireEvent.click(screen.getByRole("button", { name: "Void record" }));

    expect((await screen.findByRole("status")).textContent).toBe(
      "Voided: 12:00 PM Energy drink + 10, paid ₱500.00, by Jeyo.",
    );
    await waitFor(() => {
      expect(rowsOf("Restocks")).toEqual([
        "12:00 PM Energy drink + 10, paid ₱500.00, by Jeyo (voided)",
      ]);
    });
    expect(sent()).toContainEqual({
      request: "POST /api/corrections/restocks/5/void",
      body: { reason: "Typed 10 for 1" },
    });
  });

  it("corrects a payment to GCash, needing the reference number, and names one already on file", async () => {
    serve({
      [DAY_URL]: json(200, DAY),
      "PATCH /api/corrections/payments/1": json(409, { error: "reference_on_file" }),
    });
    open();
    await screen.findByText(/Ana Cruz/);
    fireEvent.click(screen.getByRole("button", { name: "Change how it was paid" }));
    const form = within(screen.getByRole("form", { name: "Change how it was paid" }));
    fireEvent.change(form.getByLabelText("Paid by"), { target: { value: "gcash" } });
    fireEvent.change(form.getByLabelText("Why change it"), { target: { value: "Paid by GCash" } });

    fireEvent.click(form.getByRole("button", { name: "Save correction" }));
    expect(
      form.getByText("Type the reference number from the GCash or Maya receipt"),
    ).toBeDefined();

    fireEvent.change(form.getByLabelText("Reference number"), {
      target: { value: "1023 456 789" },
    });
    fireEvent.click(form.getByRole("button", { name: "Save correction" }));

    expect((await form.findByRole("alert")).textContent).toMatch(/already on file/);
    expect(sent()).toContainEqual({
      request: "PATCH /api/corrections/payments/1",
      body: { method: "gcash", referenceNumber: "1023 456 789", reason: "Paid by GCash" },
    });
  });

  it("says when the gym PC can't be reached", async () => {
    serve({});
    open();

    expect((await screen.findByRole("alert")).textContent).toMatch(/reach the gym PC/);
  });
});
