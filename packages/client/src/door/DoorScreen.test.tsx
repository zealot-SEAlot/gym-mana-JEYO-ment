// A walk-in's day pass from the door tablet, start to finish. The camera picture is pretend: jsdom
// has no video or canvas (the real camera is checked in e2e/door-day-pass.spec.ts)
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMock, json, sent, serve } from "../test-server.ts";
import { DoorScreen } from "./DoorScreen.tsx";

const PRICE = { "GET /api/approvals/day-passes/price": json(200, { priceCentavos: 8000 }) };
const ANSWER = "GET /api/approvals/day-passes/7";
const answer = (status: string, more: object = {}) =>
  json(200, { status, rejectionReason: null, validOn: null, ...more });

const onUnpaired = vi.fn();
let stopCamera: ReturnType<typeof vi.fn>;

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  onUnpaired.mockReset();
  sessionStorage.clear();
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  stopCamera = vi.fn();
  Object.defineProperty(navigator, "mediaDevices", {
    value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: stopCamera }] }) },
    configurable: true,
  });
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(1920);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => {
    done(new Blob(["receipt"], { type: "image/jpeg" }));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

const press = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
};
const heading = (name: string) => screen.findByRole("heading", { name });

async function openForm() {
  render(<DoorScreen onUnpaired={onUnpaired} />);
  press(/^Buy a day pass/);
  await screen.findByText("₱80.00");
}

async function sendRequest() {
  await openForm();
  fireEvent.click(screen.getByRole("radio", { name: "Maya" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "1023 456" } });
  press("Take the photo");
  press("Send to the front desk");
  await heading("Scan your card");
}

describe("DoorScreen", () => {
  it("AE17: sends the request, keeps scanning while it waits, then shows the pass for 60 seconds", async () => {
    serve({
      ...PRICE,
      "POST /api/approvals/day-passes": json(201, { id: 7 }),
      [ANSWER]: answer("waiting"),
    });
    await sendRequest();

    const [, request] = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    const form = request!.body as FormData;
    expect([form.get("method"), form.get("referenceNumber")]).toEqual(["maya", "1023 456"]);
    expect(form.get("photo")).toBeInstanceOf(Blob);
    // The browser writes this header, with the form's own separator in it
    expect(request!.headers).not.toHaveProperty("Content-Type");
    expect(screen.getByText(/^Day pass requested/)).toBeDefined();
    expect(screen.queryByRole("button", { name: /^Buy a day pass/ })).toBeNull();
    await wait(3000);
    expect(sent().filter((one) => one.request === ANSWER)).toHaveLength(1);

    serve({ [ANSWER]: answer("approved", { validOn: "2026-11-30" }) });
    await wait(3000);

    expect(await heading("Your day pass")).toBeDefined();
    expect(screen.getByRole("img").getAttribute("src")).toBe("/api/approvals/day-passes/7/qr.svg");
    expect(screen.getByText(/November 30, 2026/)).toBeDefined();
    await wait(59_000);
    expect(screen.queryByRole("heading", { name: "Scan your card" })).toBeNull();
    await wait(1000);
    expect(screen.getByRole("heading", { name: "Scan your card" })).toBeDefined();
    expect(screen.getByRole("button", { name: /^Buy a day pass/ })).toBeDefined();
  });

  it("still finds the answer after the page reloads, and shows why a request was rejected", async () => {
    sessionStorage.setItem("day-pass-request", "7");
    serve({ [ANSWER]: answer("rejected", { rejectionReason: "No payment arrived" }) });
    render(<DoorScreen onUnpaired={onUnpaired} />);
    await wait(3000);

    expect(await heading("Please see the front desk")).toBeDefined();
    expect(screen.getByText(/No payment arrived/)).toBeDefined();
    press("Done");
    expect(sessionStorage.getItem("day-pass-request")).toBeNull();
    expect(await heading("Scan your card")).toBeDefined();
  });

  it("AE18: sends the walk-in to the front desk when nobody answered", async () => {
    sessionStorage.setItem("day-pass-request", "7");
    serve({ [ANSWER]: answer("expired") });
    render(<DoorScreen onUnpaired={onUnpaired} />);
    await wait(3000);

    expect(await heading("Please see the front desk")).toBeDefined();
    expect(screen.getByText(/didn't answer in time/)).toBeDefined();
  });

  it.each([
    [404, "not_found", 0],
    [401, "signed_out", 1],
  ])("stops asking when the server answers %i", async (status, error, unpaired) => {
    sessionStorage.setItem("day-pass-request", "7");
    serve({ [ANSWER]: json(status, { error }) });
    render(<DoorScreen onUnpaired={onUnpaired} />);
    await wait(3000);
    expect(onUnpaired).toHaveBeenCalledTimes(unpaired);
  });

  it("needs a reference number and a photo, and says when the reference was used (AE19)", async () => {
    serve({
      ...PRICE,
      "POST /api/approvals/day-passes": json(409, { error: "reference_on_file" }),
    });
    await openForm();
    // Scans typed by a scanner belong to the scan screen only
    fireEvent.keyDown(window, { key: "1" });

    press("Send to the front desk");
    expect(screen.getByRole("textbox").getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "1023" } });
    press("Send to the front desk");
    expect(screen.getByRole("alert").textContent).toBe("Take a photo of your receipt first.");
    press("Take the photo");
    press("Take it again");
    press("Take the photo");
    press("Send to the front desk");

    expect((await screen.findByText(/already used/)).getAttribute("role")).toBe("alert");
    expect(sent().filter(({ request }) => request.startsWith("POST"))).toHaveLength(1);
  });

  it("goes back to scanning, camera off, when someone walks away or cancels", async () => {
    serve(PRICE);
    await openForm();
    await wait(119_000);
    fireEvent.pointerDown(window);
    await wait(119_000);
    expect(screen.getByRole("heading", { name: "Buy a day pass" })).toBeDefined();
    stopCamera.mockClear();
    await wait(1000);
    expect(screen.getByRole("heading", { name: "Scan your card" })).toBeDefined();
    expect(stopCamera).toHaveBeenCalled();

    press(/^Buy a day pass/);
    press("Cancel");
    expect(screen.getByRole("heading", { name: "Scan your card" })).toBeDefined();
  });

  it("sends the walk-in to the desk when the camera won't start", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => Promise.reject(new Error("no camera")) },
      configurable: true,
    });
    serve(PRICE);
    await openForm();

    expect((await screen.findByRole("alert")).textContent).toMatch(/front desk/);
  });

  it("asks for a new pairing code when the owner revoked the tablet", async () => {
    serve({ "GET /api/approvals/day-passes/price": json(401, { error: "signed_out" }) });
    render(<DoorScreen onUnpaired={onUnpaired} />);
    press(/^Buy a day pass/);
    await wait(10);
    expect(onUnpaired).toHaveBeenCalled();
  });
});
