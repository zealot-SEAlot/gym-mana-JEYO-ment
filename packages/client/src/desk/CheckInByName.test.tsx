import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, noContent, sent, serve } from "../test-server.ts";
import { CheckInByName } from "./CheckInByName.tsx";

const ANA = { id: 7, name: "Ana Cruz", hasPhoto: true, expiresOn: "2099-12-31" };
const BEN = { id: 8, name: "Ben Reyes", hasPhoto: false, expiresOn: "2020-01-31" };

function search(name: string): void {
  fireEvent.change(screen.getByRole("textbox", { name: "Member name" }), {
    target: { value: name },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CheckInByName", () => {
  it("finds members by name and checks an active one in", async () => {
    serve({
      "GET /api/members?name=ana%20c": json(200, [ANA]),
      "POST /api/check-ins": noContent,
    });
    render(<CheckInByName />);

    search("ana c");
    expect(await screen.findByText("Active through 2099-12-31")).toBeDefined();
    expect(screen.getByRole("img", { name: "Photo of Ana Cruz" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Check in Ana Cruz" }));

    expect((await screen.findByRole("status")).textContent).toBe("Ana Cruz is checked in.");
    expect(sent().at(-1)).toEqual({ request: "POST /api/check-ins", body: { memberId: 7 } });
  });

  it("won't check in an expired member, who must renew first (R16)", async () => {
    serve({ "GET /api/members?name=ben": json(200, [BEN]) });
    render(<CheckInByName />);

    search("ben");

    expect(await screen.findByText("Expired: renew before check-in")).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Check in Ben Reyes" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("sends a member whose scan is used to the door and the feed's Check in anyway", async () => {
    serve({
      "GET /api/members?name=ana": json(200, [ANA]),
      "POST /api/check-ins": json(409, { error: "already_used_today" }),
    });
    render(<CheckInByName />);

    search("ana");
    fireEvent.click(await screen.findByRole("button", { name: "Check in Ana Cruz" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /already used today's scan. Ask them to scan at the door/,
    );
  });

  it("says when nobody has that name, and when the gym PC can't be reached", async () => {
    serve({ "GET /api/members?name=zed": json(200, []) });
    render(<CheckInByName />);
    search("zed");
    expect(await screen.findByText("No member has that name.")).toBeDefined();

    serve({});
    search("zed");
    expect((await screen.findByRole("alert")).textContent).toMatch(/Can't reach the gym PC/);
  });
});
