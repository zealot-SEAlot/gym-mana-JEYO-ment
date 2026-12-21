import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, noContent, sent, serve } from "../test-server.ts";
import { ReceiptPhoto } from "./ReceiptPhoto.tsx";

// A picked file; the screen sends it as it is and the server checks it
const RECEIPT = new File(["picture bytes"], "receipt.jpg", { type: "image/jpeg" });

function choose(file: File): void {
  fireEvent.change(screen.getByLabelText("Take or choose a photo of the receipt"), {
    target: { files: [file] },
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ReceiptPhoto", () => {
  it("shows nothing for a cash payment", () => {
    const { container } = render(<ReceiptPhoto paymentId={7} method="cash" />);

    expect(container.innerHTML).toBe("");
  });

  it("sends a GCash receipt as the picture's bytes and links to it", async () => {
    serve({ "POST /api/payments/7/receipt": noContent });
    render(<ReceiptPhoto paymentId={7} method="gcash" />);

    choose(RECEIPT);
    fireEvent.click(screen.getByRole("button", { name: "Save receipt" }));

    expect((await screen.findByRole("status")).textContent).toBe("Receipt saved. View receipt");
    expect(sent()).toEqual([{ request: "POST /api/payments/7/receipt", body: undefined }]);
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(RECEIPT);
    expect(screen.getByRole("link", { name: "View receipt" }).getAttribute("href")).toBe(
      "/api/payments/7/receipt?v=1",
    );
    // A second photo replaces the first
    expect(screen.getByRole("button", { name: "Replace receipt" })).toBeDefined();
  });

  it("asks for a photo before sending anything", () => {
    render(<ReceiptPhoto paymentId={7} method="maya" />);

    fireEvent.click(screen.getByRole("button", { name: "Save receipt" }));

    expect(screen.getByRole("alert").textContent).toBe(
      "Take or choose a photo of the receipt first, or skip it.",
    );
    expect(sent()).toEqual([]);
  });

  it("says when the file isn't a photo", async () => {
    serve({ "POST /api/payments/7/receipt": json(415, { error: "not_a_photo" }) });
    render(<ReceiptPhoto paymentId={7} method="gcash" />);

    choose(RECEIPT);
    fireEvent.click(screen.getByRole("button", { name: "Save receipt" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "That file isn't a photo. Use a JPEG, PNG, or WebP picture.",
    );
  });
});
