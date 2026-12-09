import type { DoorEvent } from "@jeyos/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setSignedOutHandler } from "../api.ts";
import { fetchMock, json, noContent, sent, serve } from "../test-server.ts";
import { DoorFeed } from "./DoorFeed.tsx";

// A pretend live feed: jsdom has no EventSource, and the test decides when each event arrives
class FakeEventSource {
  static last: FakeEventSource | null = null;
  readonly url: string;
  closed = false;
  private readonly listeners = new Map<string, (message: { data: string }) => void>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.last = this;
  }

  addEventListener(type: string, listener: (message: { data: string }) => void) {
    this.listeners.set(type, listener);
  }

  removeEventListener(type: string) {
    this.listeners.delete(type);
  }

  close() {
    this.closed = true;
  }

  send(type: string, data: unknown) {
    act(() => {
      this.listeners.get(type)?.({ data: JSON.stringify(data) });
    });
  }
}

// 10:00 pm UTC on November 29 is 6:00 am on the 30th in Manila
const ACCEPTED: DoorEvent = {
  id: 1,
  at: "2026-11-29T22:00:00.000Z",
  accepted: true,
  reason: null,
  memberId: 7,
  name: "Ana Cruz",
  hasPhoto: true,
  dayPass: false,
  scannedValue: null,
  rejectionId: null,
  overridden: false,
};
const USED_TODAY: DoorEvent = {
  ...ACCEPTED,
  id: 2,
  at: "2026-11-30T10:00:00.000Z",
  accepted: false,
  reason: "already_used_today",
  scannedValue: "9F3A0C4E9F3A",
  rejectionId: 5,
};
const UNKNOWN: DoorEvent = {
  ...USED_TODAY,
  id: 3,
  reason: "invalid_code",
  memberId: null,
  name: null,
  hasPhoto: false,
  scannedValue: "<img src=x o",
  rejectionId: 6,
};

const feed = () => FakeEventSource.last!;
const cardOf = (text: string) => screen.getByText(text).closest("li")!;

beforeEach(() => {
  fetchMock.mockReset();
  FakeEventSource.last = null;
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
  setSignedOutHandler(() => undefined);
});

describe("DoorFeed", () => {
  it("loads today's scans, then listens from the last one, newest first", async () => {
    serve({ "GET /api/desk-feed/today": json(200, [ACCEPTED]) });
    render(<DoorFeed />);

    expect(await screen.findByText("Ana Cruz")).toBeDefined();
    expect(feed().url).toBe("/api/desk-feed?after=1");
    feed().send("message", USED_TODAY);
    // A repeat of a scan already shown is ignored
    feed().send("message", USED_TODAY);

    const cards = within(screen.getByRole("list", { name: "Door scans, newest first" }))
      .getAllByRole("listitem")
      .map((card) => card.textContent);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain("Rejected: Already used today.");
    expect(cards[1]).toContain("Accepted");
    expect(cards[1]).toContain("6:00");
  });

  it("AE2: shows the member's photo from the guarded photo route", async () => {
    serve({ "GET /api/desk-feed/today": json(200, [ACCEPTED]) });
    render(<DoorFeed />);

    const photo = await screen.findByRole("img", { name: "Photo of Ana Cruz" });
    expect(photo.getAttribute("src")).toBe("/api/members/7/photo");
  });

  it("shows a scanned value holding HTML as plain text, never as a page element", async () => {
    serve({ "GET /api/desk-feed/today": json(200, [UNKNOWN]) });
    render(<DoorFeed />);

    expect(await screen.findByText("Scanned: <img src=x o")).toBeDefined();
    expect(screen.getByText("Unknown code")).toBeDefined();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("AE1: checks a member in anyway from their already-used rejection, once", async () => {
    serve({
      "GET /api/desk-feed/today": json(200, [ACCEPTED, USED_TODAY]),
      "POST /api/check-ins/overrides": noContent,
    });
    render(<DoorFeed />);

    fireEvent.click(await screen.findByRole("button", { name: "Check in anyway" }));

    expect(await screen.findByText("Checked in at the desk.")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Check in anyway" })).toBeNull();
    expect(sent().at(-1)).toEqual({
      request: "POST /api/check-ins/overrides",
      body: { rejectionId: 5 },
    });
  });

  it("counts a rejection another desk already overrode as done, and explains other refusals", async () => {
    let answer = json(409, { error: "already_overridden" });
    serve({
      "GET /api/desk-feed/today": json(200, [USED_TODAY]),
      "POST /api/check-ins/overrides": () => answer(),
    });
    render(<DoorFeed />);
    fireEvent.click(await screen.findByRole("button", { name: "Check in anyway" }));
    expect(await screen.findByText("Checked in at the desk.")).toBeDefined();

    feed().send("message", { ...USED_TODAY, id: 9, rejectionId: 8 });
    answer = json(409, { error: "expired" });
    fireEvent.click(screen.getByRole("button", { name: "Check in anyway" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Ana Cruz's membership has expired. Renew it first.",
    );
  });

  it("labels a walk-in's day pass, and lets them back in later that day from its rejection (R20)", async () => {
    const passEntry: DoorEvent = {
      ...ACCEPTED,
      id: 11,
      memberId: null,
      name: null,
      hasPhoto: false,
      dayPass: true,
    };
    const passBack: DoorEvent = {
      ...passEntry,
      id: 12,
      accepted: false,
      reason: "pass_not_valid",
      scannedValue: "9F3A0C4E9F3A",
      rejectionId: 20,
    };
    let answer = noContent;
    serve({
      "GET /api/desk-feed/today": json(200, [passEntry, passBack]),
      "POST /api/check-ins/overrides": () => answer(),
    });
    render(<DoorFeed />);

    expect(await screen.findAllByText("Day pass")).toHaveLength(2);
    // A pass's scanned value is its own token, so it isn't shown like an unknown code's
    expect(screen.queryByText(/Scanned:/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check in anyway" }));
    expect(await screen.findByText("Checked in at the desk.")).toBeDefined();
    expect(sent().at(-1)).toEqual({
      request: "POST /api/check-ins/overrides",
      body: { rejectionId: 20 },
    });

    // The next day, yesterday's pass is refused
    answer = json(409, { error: "pass_not_valid" });
    feed().send("message", { ...passBack, id: 13, rejectionId: 21 });
    fireEvent.click(screen.getByRole("button", { name: "Check in anyway" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Sell a new pass/);
  });

  it("says when there are no scans yet, and when the gym PC can't be reached", async () => {
    serve({ "GET /api/desk-feed/today": json(200, []) });
    const { unmount } = render(<DoorFeed />);
    expect(await screen.findByText("No scans at the door yet today.")).toBeDefined();
    expect(feed().url).toBe("/api/desk-feed?after=0");
    unmount();
    expect(feed().closed).toBe(true);

    serve({});
    render(<DoorFeed />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Can't reach the gym PC/);
  });

  it("pauses when the session ends, then marks the scans that arrived meanwhile", async () => {
    const signedOut = vi.fn<(feedPaused: boolean) => void>();
    setSignedOutHandler(signedOut);
    serve({ "GET /api/desk-feed/today": json(200, [ACCEPTED]) });
    const { unmount } = render(<DoorFeed />);
    await screen.findByText("Ana Cruz");

    feed().send("signed_out", {});

    expect(feed().closed).toBe(true);
    expect(signedOut).toHaveBeenCalledWith(true);
    // The shell shows its sign-in screen in the feed's place; after sign-in the feed comes back
    unmount();
    serve({ "GET /api/desk-feed/today": json(200, [ACCEPTED, USED_TODAY, UNKNOWN]) });
    render(<DoorFeed />);

    await screen.findByText("Unknown code");
    expect(screen.getByRole("status").textContent).toMatch(/While you were signed out/);
    expect(cardOf("Unknown code").className).toContain("door-event-missed");
    expect(cardOf("Rejected: Already used today.").textContent).toContain(
      "While you were signed out",
    );
    expect(screen.getAllByText("While you were signed out")).toHaveLength(2);
  });
});
