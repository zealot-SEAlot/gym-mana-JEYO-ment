import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { MemberCodesPage } from "./MemberCodesPage.tsx";

const confirmMock = vi.fn<(message?: string) => boolean>();

beforeEach(() => {
  fetchMock.mockReset();
  confirmMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("confirm", confirmMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MemberCodesPage (R9)", () => {
  const replaceAll = () => {
    fireEvent.click(screen.getByRole("button", { name: "Replace every member's code" }));
  };

  it("replaces every code once the owner confirms, and says how many", async () => {
    serve({ "POST /api/members/codes": json(200, { replaced: 42 }) });
    render(<MemberCodesPage />);

    confirmMock.mockReturnValue(false);
    replaceAll();
    expect(sent()).toEqual([]);

    confirmMock.mockReturnValue(true);
    replaceAll();

    expect((await screen.findByRole("status")).textContent).toContain("Replaced 42 codes.");
    expect(sent()).toEqual([{ request: "POST /api/members/codes", body: undefined }]);
  });

  it("says when the gym PC can't be reached", async () => {
    serve({});
    confirmMock.mockReturnValue(true);
    render(<MemberCodesPage />);

    replaceAll();

    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the gym PC.");
  });
});
