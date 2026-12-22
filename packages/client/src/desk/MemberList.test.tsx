import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, serve } from "../test-server.ts";
import { ExpiringSoon } from "./ExpiringSoon.tsx";
import { MemberList } from "./MemberList.tsx";

const MEMBERS = [
  { id: 1, name: "Ana Cruz", expiresOn: "2026-12-25", status: "active" },
  { id: 2, name: "Ben Reyes", expiresOn: "2026-12-03", status: "expiring_soon" },
  { id: 3, name: "Carla Diaz", expiresOn: "2026-11-01", status: "expired" },
  { id: 4, name: "Dan Lim", expiresOn: null, status: "expired" },
  { id: 5, name: "Eve Tan", expiresOn: "2026-12-01", status: "expiring_soon" },
];

function show(element: React.ReactNode) {
  render(<MemoryRouter>{element}</MemoryRouter>);
}

// The list item that holds a member's name. The Renew link holds the name too, for screen readers.
async function rowOf(name: string): Promise<HTMLElement> {
  const row = (await screen.findByText(name, { selector: "strong *, strong" })).closest("li");
  if (row === null) {
    throw new Error(`no row for ${name}`);
  }
  return row;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MemberList", () => {
  it("shows each member's status word beside its color, the expiry, and a renew link (R10)", async () => {
    serve({ "GET /api/members": json(200, MEMBERS) });
    show(<MemberList />);

    expect((await rowOf("Ana Cruz")).textContent).toContain("Active");
    expect((await rowOf("Ana Cruz")).textContent).toContain("Active through December 25, 2026");
    expect((await rowOf("Ben Reyes")).textContent).toContain("Expiring soon");
    expect((await rowOf("Carla Diaz")).textContent).toContain("Expired November 1, 2026");
    expect((await rowOf("Dan Lim")).textContent).toContain("Never active");
    // The word carries the status; the color is a class beside it
    expect(screen.getAllByText("Expiring soon")[0]?.className).toBe("status status-expiring_soon");
    expect(screen.getByRole("link", { name: "Renew Ben Reyes" }).getAttribute("href")).toBe(
      "/desk/renew?member=2",
    );
  });

  it("narrows the list by name, ignoring case", async () => {
    serve({ "GET /api/members": json(200, MEMBERS) });
    show(<MemberList />);
    await rowOf("Ana Cruz");

    fireEvent.change(screen.getByRole("searchbox", { name: "Find by name" }), {
      target: { value: "REY" },
    });

    expect(
      screen.getAllByRole("listitem").map((row) => row.querySelector("strong")?.textContent),
    ).toEqual(["Ben Reyes"]);
    fireEvent.change(screen.getByRole("searchbox", { name: "Find by name" }), {
      target: { value: "nobody" },
    });
    expect(screen.getByText("No member has that name.")).toBeDefined();
  });

  it("says when there are no members yet", async () => {
    serve({ "GET /api/members": json(200, []) });
    show(<MemberList />);
    expect(await screen.findByText("No members yet.")).toBeDefined();
  });

  it("says when the gym PC can't be reached", async () => {
    serve({});
    show(<MemberList />);
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the gym PC.");
  });
});

describe("ExpiringSoon (R12)", () => {
  it("lists only members expiring soon, soonest first", async () => {
    serve({ "GET /api/members": json(200, MEMBERS) });
    show(<ExpiringSoon />);

    await rowOf("Eve Tan");
    expect(
      screen.getAllByRole("listitem").map((row) => row.querySelector("strong")?.textContent),
    ).toEqual(["Eve Tan", "Ben Reyes"]);
  });

  it("says when nobody is expiring soon", async () => {
    serve({ "GET /api/members": json(200, [MEMBERS[0]]) });
    show(<ExpiringSoon />);
    expect(await screen.findByText("Nobody is expiring soon.")).toBeDefined();
  });

  it("says when the list can't be loaded", async () => {
    serve({});
    show(<ExpiringSoon />);
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the gym PC.");
  });
});
