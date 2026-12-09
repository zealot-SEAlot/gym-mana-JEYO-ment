import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { MemberAccessCode } from "./MemberAccessCode.tsx";

function show(onlineBackup: boolean) {
  render(
    <MemoryRouter>
      <MemberAccessCode memberId={2} name="Ana Cruz" onlineBackup={onlineBackup} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MemberAccessCode (U18)", () => {
  it("gives a one-time code with the member number, and links to the password screen", async () => {
    serve({
      "POST /api/member-login/codes": json(201, {
        code: "K7QM-2XRT-9HPA-WD3N-E5YB",
        expiresAt: "2026-12-07T10:30:00.000Z",
      }),
    });
    show(true);

    fireEvent.click(screen.getByRole("button", { name: "Give an online login code" }));

    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("K7QM-2XRT-9HPA-WD3N-E5YB");
    expect(status.textContent).toContain("Member number: 2");
    expect(status.textContent).toContain("6:30");
    expect(
      screen.getByRole("link", { name: "Let Ana Cruz set the password now" }).getAttribute("href"),
    ).toBe("/desk/members/2/online-password");
    expect(sent()).toEqual([{ request: "POST /api/member-login/codes", body: { memberId: 2 } }]);
    // Asking again, for a forgotten password, replaces the code
    expect(screen.getByRole("button", { name: "Give a new code" })).toBeDefined();
  });

  it("says a member who declined the online backup can't have an online login (R8)", () => {
    show(false);

    expect(screen.getByText(/said no to the online backup/).textContent).toContain(
      "can't have an online login",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows the server's refusal as a sentence", async () => {
    serve({ "POST /api/member-login/codes": json(409, { error: "no_online_backup" }) });
    show(true);

    fireEvent.click(screen.getByRole("button", { name: "Give an online login code" }));

    expect((await screen.findByRole("alert")).textContent).toContain("can't have an online login");
  });
});
