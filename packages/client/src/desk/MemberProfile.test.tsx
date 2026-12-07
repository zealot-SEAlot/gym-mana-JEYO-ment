import { fireEvent, render, screen } from "@testing-library/react";
import { CONSENT_TEXT } from "@jeyos/shared";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SignedInContext } from "../auth/signed-in.ts";
import { fetchMock, json, noContent, sent, serve } from "../test-server.ts";
import { MemberProfile } from "./MemberProfile.tsx";

const ANA = {
  id: 2,
  code: "9F3A",
  name: "Ana Cruz",
  phone: "09171234567",
  email: "ana@example.com",
  hasPhoto: true,
  onlineBackup: true,
  reminders: true,
  expiresOn: "2026-12-25",
  status: "active",
};

const confirmMock = vi.fn<(message?: string) => boolean>();

function show(role: "owner" | "staff") {
  render(
    <SignedInContext value={{ displayName: role === "owner" ? "Jeyo" : "Lee", role }}>
      <MemoryRouter initialEntries={["/desk/members/2"]}>
        <Routes>
          <Route path="/desk/members/:id" element={<MemberProfile />} />
        </Routes>
      </MemoryRouter>
    </SignedInContext>,
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const box = (name: string) => screen.getByRole("textbox", { name });
const writes = () => sent().filter(({ request }) => !request.startsWith("GET"));

beforeEach(() => {
  fetchMock.mockReset();
  confirmMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("confirm", confirmMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MemberProfile, as staff", () => {
  it("shows the member with their status, photo, card, and renew link", async () => {
    serve({ "GET /api/members/2": json(200, ANA) });
    show("staff");

    expect(await screen.findByRole("heading", { name: "Ana Cruz" })).toBeDefined();
    expect(screen.getByText("Active").className).toBe("status status-active");
    expect(screen.getByRole("img", { name: "Photo of Ana Cruz" })).toBeDefined();
    expect(screen.getByRole("img", { name: "QR code for Ana Cruz" })).toBeDefined();
    expect(screen.getByRole("link", { name: "Renew Ana Cruz" }).getAttribute("href")).toBe(
      "/desk/renew?member=2",
    );
    expect(screen.getByRole("heading", { name: "Replace the photo" })).toBeDefined();
  });

  it("saves a new phone without sending the name, which only the owner may change (R59)", async () => {
    serve({ "GET /api/members/2": json(200, ANA), "PATCH /api/members/2": noContent });
    show("staff");
    await screen.findByRole("heading", { name: "Ana Cruz" });

    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    expect(screen.getByText("Only the owner can change the name.")).toBeDefined();
    fireEvent.change(box("Mobile number"), { target: { value: "0918 765 4321" } });
    fireEvent.click(button("Save contact details"));

    expect((await screen.findByRole("status")).textContent).toBe("Contact details saved.");
    expect(writes()).toEqual([
      {
        request: "PATCH /api/members/2",
        body: { phone: "09187654321", email: "ana@example.com" },
      },
    ]);
  });

  it("names a wrong phone number before sending anything", async () => {
    serve({ "GET /api/members/2": json(200, ANA) });
    show("staff");
    await screen.findByRole("heading", { name: "Ana Cruz" });

    fireEvent.change(box("Mobile number"), { target: { value: "12" } });
    fireEvent.click(button("Save contact details"));

    expect(await screen.findByText("Enter a mobile number like 0917 123 4567")).toBeDefined();
    expect(writes()).toEqual([]);
  });

  it("records a withdrawn online backup, which also turns off reminders (R8)", async () => {
    serve({ "GET /api/members/2": json(200, ANA), "POST /api/members/2/consents": noContent });
    show("staff");
    await screen.findByRole("heading", { name: "Ana Cruz" });

    fireEvent.click(screen.getByRole("checkbox", { name: /Keep an online backup copy/ }));
    fireEvent.click(button("Save answers"));

    expect((await screen.findByRole("status")).textContent).toBe("Answers saved.");
    expect(writes()).toEqual([
      {
        request: "POST /api/members/2/consents",
        body: { consentTextVersion: CONSENT_TEXT.version, onlineBackup: false, reminders: false },
      },
    ]);
  });

  it("replaces a lost code after confirming, and draws the new card", async () => {
    serve({ "GET /api/members/2": json(200, ANA), "POST /api/members/2/code": noContent });
    show("staff");
    await screen.findByRole("heading", { name: "Ana Cruz" });
    const qr = () => screen.getByRole("img", { name: "QR code for Ana Cruz" }).getAttribute("src");
    expect(qr()).toBe("/api/members/2/qr.svg");

    confirmMock.mockReturnValue(false);
    fireEvent.click(button("Replace lost or shared code"));
    expect(writes()).toEqual([]);

    confirmMock.mockReturnValue(true);
    fireEvent.click(button("Replace lost or shared code"));

    expect((await screen.findByRole("status")).textContent).toContain("Print the new card");
    expect(writes()).toEqual([{ request: "POST /api/members/2/code", body: undefined }]);
    // A new address, so the browser fetches the new QR picture
    expect(qr()).toBe("/api/members/2/qr.svg?v=1");
  });

  it("has no erase form and no carried-over date", async () => {
    serve({ "GET /api/members/2": json(200, ANA) });
    show("staff");
    await screen.findByRole("heading", { name: "Ana Cruz" });

    expect(screen.queryByRole("heading", { name: "Erase this member" })).toBeNull();
    expect(screen.queryByLabelText("Last active day")).toBeNull();
  });

  it("says when the member isn't on file", async () => {
    serve({ "GET /api/members/2": json(404, { error: "member_not_found" }) });
    show("staff");

    expect((await screen.findByRole("alert")).textContent).toBe("That member isn't on file.");
  });
});

describe("MemberProfile, as the owner", () => {
  it("renames the member", async () => {
    serve({ "GET /api/members/2": json(200, ANA), "PATCH /api/members/2": noContent });
    show("owner");
    await screen.findByRole("heading", { name: "Ana Cruz" });

    fireEvent.change(box("Name"), { target: { value: "Ana Santos" } });
    fireEvent.click(button("Save contact details"));

    expect(await screen.findByText("Contact details saved.")).toBeDefined();
    expect(writes()[0]?.body).toEqual({
      name: "Ana Santos",
      phone: "09171234567",
      email: "ana@example.com",
    });
  });

  it("retypes a carried-over date after the wrong one was voided (U21, R44)", async () => {
    serve({
      "GET /api/members/2": json(200, ANA),
      "POST /api/members/2/carried-over-expiry": noContent,
    });
    show("owner");
    await screen.findByRole("heading", { name: "Ana Cruz" });

    fireEvent.change(screen.getByLabelText("Last active day"), {
      target: { value: "2026-10-30" },
    });
    fireEvent.change(screen.getByLabelText("Same date, read back from the paper"), {
      target: { value: "2026-10-30" },
    });
    fireEvent.click(button("Save expiry date"));

    expect(await screen.findByText(/Ana Cruz is active through October 30, 2026/)).toBeDefined();
    expect(writes()).toEqual([
      { request: "POST /api/members/2/carried-over-expiry", body: { expiresOn: "2026-10-30" } },
    ]);
  });

  it("erases the member with a reason after confirming (R62)", async () => {
    serve({ "GET /api/members/2": json(200, ANA), "POST /api/members/2/erasure": noContent });
    show("owner");
    await screen.findByRole("heading", { name: "Ana Cruz" });

    fireEvent.click(button("Erase Ana Cruz"));
    expect(await screen.findByText("Say why, like: asked in writing on November 30")).toBeDefined();

    confirmMock.mockReturnValue(true);
    fireEvent.change(box("Reason (no names)"), { target: { value: "Asked in writing" } });
    fireEvent.click(button("Erase Ana Cruz"));

    expect(await screen.findByRole("heading", { name: "Member erased" })).toBeDefined();
    expect(confirmMock).toHaveBeenCalledWith(expect.stringContaining("can't be brought back"));
    expect(writes()).toEqual([
      { request: "POST /api/members/2/erasure", body: { reason: "Asked in writing" } },
    ]);
  });

  it("says why an erasure failed", async () => {
    serve({ "GET /api/members/2": json(200, ANA) });
    show("owner");
    await screen.findByRole("heading", { name: "Ana Cruz" });
    confirmMock.mockReturnValue(true);

    fireEvent.change(box("Reason (no names)"), { target: { value: "Asked in writing" } });
    fireEvent.click(button("Erase Ana Cruz"));

    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the gym PC.");
  });
});
