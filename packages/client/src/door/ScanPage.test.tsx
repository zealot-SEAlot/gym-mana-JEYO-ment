import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { ScanPage } from "./ScanPage.tsx";
import { qrDetector } from "./scanner.ts";
import type { QrDetector } from "./scanner.ts";

// The real repeat check, but a pretend detector, since jsdom has no camera picture to read
vi.mock("./scanner.ts", async (importActual) => ({
  ...(await importActual<typeof import("./scanner.ts")>()),
  qrDetector: vi.fn(),
}));

const CODE = "0123456789ABCDEF0123456789ABCDEF";
const MARIA = { accepted: true, reason: null, name: "Maria Santos", photo: null };

// A keyboard-style scanner "types" the code and presses Enter (KTD4)
function scannerTypes(text: string): void {
  for (const key of [...text, "Enter"]) {
    fireEvent.keyDown(window, { key });
  }
}

// A camera whose every picture shows the code; returns its stop button
function cameraShowing(code: string) {
  const stop = vi.fn();
  const getUserMedia = vi.fn(() => Promise.resolve({ getTracks: () => [{ stop }] }));
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  vi.mocked(qrDetector).mockResolvedValue({
    // Only rawValue is read; a real result also says where the code sits in the picture
    detect: () => Promise.resolve([{ rawValue: code }]) as ReturnType<QrDetector["detect"]>,
  });
  return { stop, getUserMedia };
}

function scansSent(): number {
  return sent().filter(({ request }) => request === "POST /api/check-ins/scan").length;
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  // Real time still moves, so findBy… keeps working; wait() jumps ahead
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  // jsdom has no camera; the tests that need one add it
  Reflect.deleteProperty(navigator, "mediaDevices");
});

describe("ScanPage", () => {
  it("sends what a keyboard-style scanner types, and shows a member without a photo (AE7)", async () => {
    serve({ "POST /api/check-ins/scan": json(200, MARIA) });
    render(<ScanPage onUnpaired={vi.fn()} />);

    scannerTypes(CODE);

    expect(await screen.findByText("Maria Santos")).toBeDefined();
    expect(screen.getByRole("status").textContent).toBe("Welcome!Maria Santos");
    expect(screen.queryByRole("img")).toBeNull();
    expect(sent()).toContainEqual({
      request: "POST /api/check-ins/scan",
      body: { scannedValue: CODE },
    });
  });

  it("shows the photo and the reason for a refusal", async () => {
    const photo = "data:image/jpeg;base64,/9j/4AAQ";
    serve({
      "POST /api/check-ins/scan": json(200, {
        accepted: false,
        reason: "already_used_today",
        name: "Maria Santos",
        photo,
      }),
    });
    render(<ScanPage onUnpaired={vi.fn()} />);

    scannerTypes(CODE);

    const picture = await screen.findByRole("img", { name: "Photo of Maria Santos" });
    expect(picture.getAttribute("src")).toBe(photo);
    expect(screen.getByText("Not accepted")).toBeDefined();
    expect(
      screen.getByText("This code was already used today. Please see the front desk."),
    ).toBeDefined();
  });

  it("clears the result, photo included, 5 seconds after it appears", async () => {
    serve({
      "POST /api/check-ins/scan": json(200, { ...MARIA, photo: "data:image/png;base64,iV" }),
    });
    render(<ScanPage onUnpaired={vi.fn()} />);

    scannerTypes(CODE);
    await screen.findByText("Maria Santos");
    await wait(4900);
    expect(screen.getByRole("img")).toBeDefined();
    await wait(100);

    expect(screen.queryByText("Maria Santos")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("sends a camera read the same way, once while the card stays in view", async () => {
    serve({ "POST /api/check-ins/scan": json(200, MARIA) });
    const camera = cameraShowing(CODE);
    const { unmount } = render(<ScanPage onUnpaired={vi.fn()} />);

    expect(await screen.findByText("Maria Santos")).toBeDefined();
    // The detector sees the card about 7 times a second for 2 more seconds
    await wait(2000);

    expect(scansSent()).toBe(1);
    expect(sent()[0]).toEqual({
      request: "POST /api/check-ins/scan",
      body: { scannedValue: CODE },
    });
    expect(camera.getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: "environment" },
      audio: false,
    });
    // Leaving the screen turns the camera off
    unmount();
    expect(camera.stop).toHaveBeenCalled();
  });

  it("turns the camera off and says so when the QR reader can't start", async () => {
    const camera = cameraShowing(CODE);
    vi.mocked(qrDetector).mockRejectedValue(new Error("wasm streaming compile failed"));
    render(<ScanPage onUnpaired={vi.fn()} />);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "The camera couldn't start. Reload the page; a plugged-in scanner still works meanwhile.",
    );
    expect(camera.stop).toHaveBeenCalled();
  });

  it("turns the camera off when the screen closes while it is still starting", async () => {
    serve({ "POST /api/check-ins/scan": json(200, MARIA) });
    const camera = cameraShowing(CODE);
    const { unmount } = render(<ScanPage onUnpaired={vi.fn()} />);

    unmount();
    await wait(1000);

    expect(camera.stop).toHaveBeenCalled();
    expect(scansSent()).toBe(0);
  });

  it("sends the same code again once it has been out of sight for 3 seconds", async () => {
    serve({ "POST /api/check-ins/scan": json(200, MARIA) });
    render(<ScanPage onUnpaired={vi.fn()} />);

    scannerTypes(CODE);
    scannerTypes(CODE);
    await screen.findByText("Maria Santos");
    expect(scansSent()).toBe(1);

    await wait(3000);
    scannerTypes(CODE);
    await wait(0);
    expect(scansSent()).toBe(2);
  });

  it.each([
    [
      new DOMException("", "NotAllowedError"),
      "The camera is blocked. Allow the camera for this page in the browser's site settings, then reload. A plugged-in scanner still works.",
    ],
    [
      new DOMException("", "NotFoundError"),
      "No camera was found on this tablet. A plugged-in scanner still works.",
    ],
  ])("says why the camera didn't start (%#)", async (refusal, message) => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => Promise.reject(refusal) },
      configurable: true,
    });
    render(<ScanPage onUnpaired={vi.fn()} />);

    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });

  it("says the camera couldn't start where the browser gives no camera at all", async () => {
    // A page opened over plain http:// has no navigator.mediaDevices
    serve({ "POST /api/check-ins/scan": json(200, MARIA) });
    render(<ScanPage onUnpaired={vi.fn()} />);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "The camera couldn't start. Reload the page; a plugged-in scanner still works meanwhile.",
    );
    // The scanner still works
    scannerTypes(CODE);
    expect(await screen.findByText("Maria Santos")).toBeDefined();
  });

  it.each([
    [
      undefined,
      "Can't reach the gym PC. Check that it is on and that this device is on the gym Wi-Fi.",
    ],
    [
      json(429, { error: "too_many_tries" }),
      "Too many scans from this tablet. Wait a minute, then scan again.",
    ],
  ])("says why a scan couldn't be sent (%#)", async (answer, message) => {
    serve(answer === undefined ? {} : { "POST /api/check-ins/scan": answer });
    const onUnpaired = vi.fn();
    render(<ScanPage onUnpaired={onUnpaired} />);

    scannerTypes(CODE);

    expect(await screen.findByText(message)).toBeDefined();
    expect(onUnpaired).not.toHaveBeenCalled();
  });

  it("hands back to pairing when the owner revoked the tablet", async () => {
    serve({ "POST /api/check-ins/scan": json(403, { error: "not_allowed" }) });
    const onUnpaired = vi.fn();
    render(<ScanPage onUnpaired={onUnpaired} />);

    scannerTypes(CODE);
    await wait(0);

    expect(onUnpaired).toHaveBeenCalled();
  });

  it("ignores Enter on its own and keys pressed with Ctrl", async () => {
    serve({ "POST /api/check-ins/scan": json(200, MARIA) });
    render(<ScanPage onUnpaired={vi.fn()} />);

    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "r", ctrlKey: true });
    scannerTypes(CODE);
    await screen.findByText("Maria Santos");

    expect(sent()).toEqual([{ request: "POST /api/check-ins/scan", body: { scannedValue: CODE } }]);
  });
});
