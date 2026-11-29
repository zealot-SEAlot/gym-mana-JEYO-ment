import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { qrDetector, repeatFilter } from "./scanner.ts";

// A stand-in for the polyfill, so these tests never load the real WebAssembly reader
const polyfill = vi.hoisted(() => ({
  prepareZXingModule: vi.fn(),
  BarcodeDetector: vi.fn(function (this: { kind: string }) {
    this.kind = "polyfill";
  }),
}));
vi.mock("barcode-detector/ponyfill", () => polyfill);

// A browser's own detector that reads the given formats
function builtInReading(formats: string[]) {
  return Object.assign(
    vi.fn(function (this: { kind: string }) {
      this.kind = "built-in";
    }),
    { getSupportedFormats: () => Promise.resolve(formats) },
  );
}

beforeEach(() => {
  polyfill.prepareZXingModule.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("qrDetector", () => {
  it("uses the browser's own detector when it reads QR codes", async () => {
    vi.stubGlobal("BarcodeDetector", builtInReading(["ean_13", "qr_code"]));

    expect(await qrDetector()).toEqual({ kind: "built-in" });
    expect(polyfill.prepareZXingModule).not.toHaveBeenCalled();
  });

  it.each([
    ["is missing", undefined],
    ["can't read QR codes", builtInReading(["ean_13"])],
  ])("loads the polyfill when the browser's detector %s", async (_why, builtIn) => {
    vi.stubGlobal("BarcodeDetector", builtIn);

    expect(await qrDetector()).toEqual({ kind: "polyfill" });
    expect(polyfill.BarcodeDetector).toHaveBeenCalledWith({ formats: ["qr_code"] });
  });

  it("points the polyfill at the .wasm file bundled with the page, never a CDN", async () => {
    vi.stubGlobal("BarcodeDetector", undefined);
    await qrDetector();

    const [{ overrides, fireImmediately }] = polyfill.prepareZXingModule.mock.calls[0] as [
      {
        overrides: { locateFile: (path: string, prefix: string) => string };
        fireImmediately: boolean;
      },
    ];
    // Loaded straight away, so a reader that can't start is reported before anyone scans
    expect(fireImmediately).toBe(true);
    const wasmAddress = overrides.locateFile("zxing_reader.wasm", "https://cdn.example/");
    expect(wasmAddress).toMatch(/^\/.*zxing_reader.*\.wasm$/);
    // Anything else it asks for keeps its own address
    expect(overrides.locateFile("other.data", "/assets/")).toBe("/assets/other.data");
  });

  it("bundles the same zxing-wasm version the polyfill was built for", async () => {
    // package.json names zxing-wasm only so the build can bundle its .wasm file; a mismatch would
    // load a reader the polyfill's code doesn't fit
    const ours = await vi.importActual<{ ZXING_WASM_VERSION: string }>("zxing-wasm/reader");
    const its = await vi.importActual<{ ZXING_WASM_VERSION: string }>("barcode-detector/ponyfill");

    expect(ours.ZXING_WASM_VERSION).toBe(its.ZXING_WASM_VERSION);
  });
});

describe("repeatFilter", () => {
  it("sends a code once while it stays in view, and again after a 3-second gap", () => {
    const shouldSend = repeatFilter(3000);

    expect(shouldSend("A", 0)).toBe(true);
    // Seen six times a second for five seconds: each sighting is within 3 seconds of the last
    for (let ms = 150; ms <= 5000; ms += 150) {
      expect(shouldSend("A", ms)).toBe(false);
    }
    expect(shouldSend("A", 5000 + 3000)).toBe(true);
  });

  it("sends a different code straight away", () => {
    const shouldSend = repeatFilter(3000);

    expect(shouldSend("A", 0)).toBe(true);
    expect(shouldSend("B", 100)).toBe(true);
    expect(shouldSend("A", 200)).toBe(true);
  });
});
