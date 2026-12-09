import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, noContent, sent, serve } from "../test-server.ts";
import { SetMemberPassword } from "./SetMemberPassword.tsx";

function show() {
  render(
    <MemoryRouter initialEntries={["/desk/members/2/online-password"]}>
      <Routes>
        <Route path="/desk/members/:id/online-password" element={<SetMemberPassword />} />
      </Routes>
    </MemoryRouter>,
  );
}

function fill(code: string, password: string, again = password) {
  fireEvent.change(screen.getByLabelText("Code from the desk"), { target: { value: code } });
  fireEvent.change(screen.getByLabelText("New password (at least 12 characters)"), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText("Type it again"), { target: { value: again } });
  fireEvent.click(screen.getByRole("button", { name: "Set password" }));
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SetMemberPassword (U18)", () => {
  it("sets the password with the desk code and says where it works", async () => {
    serve({ "POST /api/member-login/password": noContent });
    show();

    fill("k7qm 2xrt 9hpa wd3n e5yb", "ana's long password");

    expect((await screen.findByRole("status")).textContent).toContain("member number 2");
    expect(sent()).toEqual([
      {
        request: "POST /api/member-login/password",
        body: { memberId: 2, code: "k7qm 2xrt 9hpa wd3n e5yb", password: "ana's long password" },
      },
    ]);
  });

  it("checks a short password and a mistyped second copy before sending", () => {
    show();

    fill("K7QM", "short", "shorter");

    expect(screen.getByText("Use at least 12 characters")).toBeDefined();
    expect(screen.getByText("The two passwords are different")).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says when the code is wrong or has expired", async () => {
    serve({ "POST /api/member-login/password": json(401, { error: "member_code_expired" }) });
    show();

    fill("K7QM-2XRT-9HPA-WD3N-E5YB", "ana's long password");

    expect((await screen.findByRole("alert")).textContent).toBe(
      "That code has expired. Ask the desk for a new one.",
    );
  });
});
