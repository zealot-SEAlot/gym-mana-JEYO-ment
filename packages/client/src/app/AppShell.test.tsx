import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, feedSignedOut, setCsrfToken } from "../api.ts";
import { useSignedIn } from "../auth/signed-in.ts";
import { fetchMock, json, noContent, serve } from "../test-server.ts";
import { AppShell } from "./AppShell.tsx";
import type { Screen } from "./screens.tsx";

const LEE = { displayName: "Lee", role: "staff", csrfToken: "csrf-lee" };
const OWNER = { displayName: "Jeyo", role: "owner", csrfToken: "csrf-owner" };

// Two made-up screens, one in each group, so the tests don't depend on which real screens exist
function LeaveScreen() {
  return (
    <>
      <h1>Leave requests</h1>
      <button
        type="button"
        onClick={() => {
          void api("/leave", { userStarted: true }).catch(() => undefined);
        }}
      >
        Reload
      </button>
    </>
  );
}

// A screen opened from another one, which reads who is signed in
function OneLeaveScreen() {
  return <h1>One leave, for {useSignedIn()?.role}</h1>;
}

const SCREENS: Screen[] = [
  { path: "/leave", label: "Leave", group: "desk", element: <LeaveScreen /> },
  {
    path: "/leave/:id",
    label: "One leave",
    group: "desk",
    element: <OneLeaveScreen />,
    inMenu: false,
  },
  { path: "/owner/prices", label: "Prices", group: "owner", element: <h1>Prices</h1> },
];

function renderAt(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell screens={SCREENS} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  setCsrfToken(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AppShell", () => {
  it("shows the sign-in screen when nobody is signed in, then the shell after sign-in", async () => {
    serve({
      "GET /api/auth/session": json(200, null),
      "POST /api/auth/sign-in": json(200, LEE),
    });
    renderAt("/");

    fireEvent.change(await screen.findByRole("textbox", { name: "Sign-in name" }), {
      target: { value: "lee" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct horse battery" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Welcome, Lee" })).toBeDefined();
  });

  it("goes straight to the screen after a reload, with the CSRF token for writes", async () => {
    serve({
      "GET /api/auth/session": json(200, LEE),
      "POST /api/auth/sign-out": noContent,
    });
    renderAt("/leave");

    expect(await screen.findByRole("heading", { name: "Leave requests" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    const headers = fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>;
    expect(headers["X-CSRF-Token"]).toBe("csrf-lee");
  });

  it("shows staff only the front desk group", async () => {
    serve({ "GET /api/auth/session": json(200, LEE) });
    renderAt("/");

    const menu = await screen.findByRole("navigation", { name: "Screens" });
    expect(within(menu).getByRole("heading", { name: "Front desk" })).toBeDefined();
    expect(within(menu).getByRole("link", { name: "Leave" })).toBeDefined();
    expect(within(menu).queryByRole("heading", { name: "Owner" })).toBeNull();
    expect(within(menu).queryByRole("link", { name: "Prices" })).toBeNull();
  });

  it("shows the owner both groups, and marks the open screen", async () => {
    serve({ "GET /api/auth/session": json(200, OWNER) });
    renderAt("/owner/prices");

    expect(await screen.findByRole("heading", { name: "Prices" })).toBeDefined();
    const menu = screen.getByRole("navigation", { name: "Screens" });
    expect(within(menu).getByRole("link", { name: "Leave" })).toBeDefined();
    expect(within(menu).getByRole("link", { name: "Prices" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("leaves a screen opened from another out of the menu, and tells it who is signed in", async () => {
    serve({ "GET /api/auth/session": json(200, LEE) });
    renderAt("/leave/3");

    expect(await screen.findByRole("heading", { name: "One leave, for staff" })).toBeDefined();
    const menu = screen.getByRole("navigation", { name: "Screens" });
    expect(within(menu).queryByRole("link", { name: "One leave" })).toBeNull();
  });

  it("has no owner screen for staff who type its address", async () => {
    serve({ "GET /api/auth/session": json(200, LEE) });
    renderAt("/owner/prices");

    expect(await screen.findByRole("heading", { name: "No screen here" })).toBeDefined();
    expect(screen.queryByRole("heading", { name: "Prices" })).toBeNull();
  });

  it("signs out and returns to the sign-in screen", async () => {
    serve({
      "GET /api/auth/session": json(200, LEE),
      "POST /api/auth/sign-out": noContent,
    });
    renderAt("/leave");

    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeDefined();
  });

  it("stays signed in and says so when sign-out can't reach the gym PC", async () => {
    serve({ "GET /api/auth/session": json(200, LEE) });
    renderAt("/");

    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't sign out.");
    expect(screen.getByRole("heading", { name: "Welcome, Lee" })).toBeDefined();
  });

  it("shows the sign-in screen when a screen's request finds the session ended", async () => {
    serve({
      "GET /api/auth/session": json(200, LEE),
      "GET /api/leave": json(401, { error: "signed_out" }),
    });
    renderAt("/leave");

    fireEvent.click(await screen.findByRole("button", { name: "Reload" }));

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeDefined();
    // Only the door feed says door results are paused
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says door results are paused when the door feed finds the session ended, until sign-in", async () => {
    serve({
      "GET /api/auth/session": json(200, LEE),
      "POST /api/auth/sign-in": json(200, OWNER),
    });
    renderAt("/leave");
    await screen.findByRole("heading", { name: "Leave requests" });

    act(() => {
      feedSignedOut();
    });

    expect((await screen.findByRole("status")).textContent).toMatch(/Door results are paused/);
    fireEvent.change(screen.getByRole("textbox", { name: "Sign-in name" }), {
      target: { value: "jeyo" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct horse battery" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    // Back on the same screen, as whoever signed in, and no longer paused
    expect(await screen.findByRole("heading", { name: "Leave requests" })).toBeDefined();
    expect(screen.getByText("Jeyo")).toBeDefined();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the sign-in screen when the gym PC can't be reached on load", async () => {
    serve({});
    renderAt("/");

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeDefined();
  });

  it("shows the owner the demo banner on every screen while demo mode is on (R33)", async () => {
    serve({
      "GET /api/auth/session": json(200, OWNER),
      "GET /api/insights/demo-mode": json(200, { demo: true }),
    });
    renderAt("/leave");

    expect((await screen.findByRole("note")).textContent).toMatch(/^Demo mode/);
    fireEvent.click(screen.getByRole("link", { name: "Prices" }));
    expect(await screen.findByRole("heading", { name: "Prices" })).toBeDefined();
    expect(screen.getByRole("note")).toBeDefined();
  });

  it("never asks about demo mode for staff, whose screens show no demo data", async () => {
    serve({ "GET /api/auth/session": json(200, LEE) });
    renderAt("/leave");

    expect(await screen.findByRole("heading", { name: "Leave requests" })).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
