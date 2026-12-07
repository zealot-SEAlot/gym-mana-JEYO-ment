import { CONSENT_TEXT } from "@jeyos/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, noContent, sent, serve } from "../test-server.ts";
import { RegisterMemberPage } from "./RegisterMemberPage.tsx";

function type(label: string, value: string): void {
  fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } });
}

// The consent boxes, found by the start of their sentence
const storeBox = () => screen.getByRole("checkbox", { name: /Keep my details on the gym PC/ });
const backupBox = () => screen.getByRole("checkbox", { name: /Keep an online backup copy/ });
const remindersBox = () => screen.getByRole("checkbox", { name: /Send me expiry reminders/ });

function fillIn(): void {
  type("Name", "Ana Cruz");
  type("Mobile number", "0917 123 4567");
  fireEvent.click(storeBox());
}

const submit = () => {
  fireEvent.click(screen.getByRole("button", { name: "Register member" }));
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("RegisterMemberPage", () => {
  it("registers a member with the consent text version this screen showed", async () => {
    serve({ "POST /api/members": json(201, { id: 7, code: "9F3A" }) });
    render(<RegisterMemberPage />);

    fillIn();
    fireEvent.click(backupBox());
    fireEvent.click(remindersBox());
    submit();

    expect((await screen.findByRole("status")).textContent).toBe("Registered Ana Cruz.");
    expect(sent()).toEqual([
      {
        request: "POST /api/members",
        body: {
          name: "Ana Cruz",
          phone: "09171234567",
          email: null,
          consentTextVersion: CONSENT_TEXT.version,
          storeOnGymPc: true,
          onlineBackup: true,
          reminders: true,
        },
      },
    ]);
  });

  it("shows the consent text itself, so staff read the member what they agree to", () => {
    render(<RegisterMemberPage />);

    expect(storeBox().closest("label")?.textContent).toContain(CONSENT_TEXT.storeOnGymPc);
    expect(backupBox().closest("label")?.textContent).toContain(CONSENT_TEXT.onlineBackup);
  });

  it("refuses a member who doesn't agree to storing data on the gym PC, without asking the server", () => {
    serve({});
    render(<RegisterMemberPage />);

    type("Name", "Ana Cruz");
    type("Mobile number", "0917 123 4567");
    submit();

    expect(screen.getByText("The member must agree to this to register")).toBeDefined();
    expect(storeBox().getAttribute("aria-invalid")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows reminders only with the online backup, and clears them when the backup is unticked", () => {
    render(<RegisterMemberPage />);

    expect(remindersBox()).toHaveProperty("disabled", true);
    fireEvent.click(backupBox());
    fireEvent.click(remindersBox());
    expect(remindersBox()).toHaveProperty("checked", true);

    fireEvent.click(backupBox());
    expect(remindersBox()).toHaveProperty("checked", false);
    expect(remindersBox()).toHaveProperty("disabled", true);
  });

  it("names a mobile number the form can't use", () => {
    render(<RegisterMemberPage />);

    fillIn();
    type("Mobile number", "12345");
    submit();

    expect(screen.getByText("Enter a mobile number like 0917 123 4567")).toBeDefined();
  });

  it("asks for a reload when the screen showed an older consent text", async () => {
    const message = "Reload the page to see the current consent text";
    serve({
      "POST /api/members": json(400, {
        error: "invalid_request",
        details: { fields: { consentTextVersion: [message] } },
      }),
    });
    render(<RegisterMemberPage />);

    fillIn();
    submit();

    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });

  it("says nothing was saved when the PC's clock is behind", async () => {
    serve({ "POST /api/members": json(409, { error: "clock_behind" }) });
    render(<RegisterMemberPage />);

    fillIn();
    submit();

    expect((await screen.findByRole("alert")).textContent).toContain("nothing was saved");
  });

  describe("photo", () => {
    async function registerAna() {
      render(<RegisterMemberPage />);
      fillIn();
      submit();
      await screen.findByRole("status");
    }

    function choose(photo: File): void {
      fireEvent.change(screen.getByLabelText("Take or choose a photo"), {
        target: { files: [photo] },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save photo" }));
    }

    const photo = new File(["jpeg bytes"], "IMG_0001.jpg", { type: "image/jpeg" });

    it("sends the picked photo as it is, then shows the server's copy", async () => {
      serve({
        "POST /api/members": json(201, { id: 7, code: "9F3A" }),
        "POST /api/members/7/photo": noContent,
      });
      await registerAna();

      choose(photo);

      const shown = await screen.findByRole("img", { name: "Photo of Ana Cruz" });
      expect(shown.getAttribute("src")).toBe("/api/members/7/photo");
      expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(photo);
    });

    it("keeps the member registered and says why when the photo is refused", async () => {
      serve({
        "POST /api/members": json(201, { id: 7, code: "9F3A" }),
        "POST /api/members/7/photo": json(415, { error: "not_a_photo" }),
      });
      await registerAna();

      choose(photo);

      expect((await screen.findByRole("alert")).textContent).toBe(
        "That file isn't a photo. Use a JPEG, PNG, or WebP picture.",
      );
      expect(screen.getByRole("status").textContent).toBe("Registered Ana Cruz.");
    });

    it("asks for a photo before saving one", async () => {
      serve({ "POST /api/members": json(201, { id: 7, code: "9F3A" }) });
      await registerAna();

      fireEvent.click(screen.getByRole("button", { name: "Save photo" }));

      expect(screen.getByRole("alert").textContent).toBe(
        "Take or choose a photo first, or skip it.",
      );
    });
  });

  it("starts an empty form for the next member", async () => {
    serve({ "POST /api/members": json(201, { id: 7, code: "9F3A" }) });
    render(<RegisterMemberPage />);
    fillIn();
    submit();
    await screen.findByRole("status");

    fireEvent.click(screen.getByRole("button", { name: "Register another member" }));

    expect(screen.getByRole("textbox", { name: "Name" })).toHaveProperty("value", "");
    expect(storeBox()).toHaveProperty("checked", false);
  });

  it("shows the member's card with the QR code from the server, and prints it", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    serve({ "POST /api/members": json(201, { id: 7, code: "9F3A" }) });
    render(<RegisterMemberPage />);
    fillIn();
    submit();

    const card = await screen.findByRole("region", { name: "Member card" });
    expect(card.textContent).toContain("Ana Cruz");
    expect(screen.getByRole("img", { name: "QR code for Ana Cruz" }).getAttribute("src")).toBe(
      "/api/members/7/qr.svg",
    );
    fireEvent.click(screen.getByRole("button", { name: "Print card" }));
    expect(print).toHaveBeenCalledOnce();
  });

  it("asks for no expiry date on the desk's screen", async () => {
    serve({ "POST /api/members": json(201, { id: 7, code: "9F3A" }) });
    render(<RegisterMemberPage />);
    fillIn();
    submit();
    await screen.findByRole("status");

    expect(screen.queryByLabelText("Last active day")).toBeNull();
  });

  describe("existing member from the logbook (owner)", () => {
    async function addAna(carriedOver: () => Response) {
      serve({
        "POST /api/members": json(201, { id: 7, code: "9F3A" }),
        "POST /api/members/7/carried-over-expiry": carriedOver,
      });
      render(<RegisterMemberPage existingMember />);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Add an existing member");
      fillIn();
      submit();
      await screen.findByRole("status");
    }

    // The owner types the date, then types it again as a second person reads it (U21)
    function enterDate(day: string, readBack = day): void {
      fireEvent.change(screen.getByLabelText("Last active day"), { target: { value: day } });
      fireEvent.change(screen.getByLabelText("Same date, read back from the paper"), {
        target: { value: readBack },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save expiry date" }));
    }

    it("saves nothing when the read-back date differs (U21 double-read)", async () => {
      await addAna(noContent);

      enterDate("2026-10-30", "2026-10-03");

      expect(screen.getByText(/The two dates differ/)).toBeDefined();
      // Only the registration went to the server
      expect(sent()).toHaveLength(1);
    });

    it("saves the logbook's expiry date and says how long the member is active", async () => {
      await addAna(noContent);

      enterDate("2026-10-30");

      expect(
        await screen.findByText(
          "Ana Cruz is active through October 30, 2026, carried over from the logbook.",
        ),
      ).toBeDefined();
      expect(sent()).toContainEqual({
        request: "POST /api/members/7/carried-over-expiry",
        body: { expiresOn: "2026-10-30" },
      });
    });

    it("asks for a date before saving", async () => {
      await addAna(noContent);

      enterDate("");

      expect(screen.getByText("Enter a date like 2026-10-30")).toBeDefined();
      expect(sent()).toHaveLength(1);
    });

    it("explains a second carried-over date", async () => {
      await addAna(json(409, { error: "already_carried_over" }));

      enterDate("2026-10-30");

      expect((await screen.findByRole("alert")).textContent).toContain(
        "already has a carried-over date",
      );
    });
  });
});
