// The door tablet's QR reader (KTD4, U22). Chromium on Android has a built-in BarcodeDetector; where
// it is missing or can't read QR codes, the barcode-detector polyfill does the same job with ZXing
// compiled to WebAssembly. The polyfill would fetch its .wasm file from a CDN on the internet, so
// the build bundles that file and the polyfill is told to load it from the gym PC instead.
import type { BarcodeDetector as Polyfill } from "barcode-detector/ponyfill";
// Vite copies the file into the build and gives back its address on the gym PC
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";

/** What the scan page needs from a detector: the QR codes in the camera's current picture. */
export type QrDetector = Pick<Polyfill, "detect">;

/** The built-in detector when it can read QR codes, otherwise the bundled polyfill. */
export async function qrDetector(): Promise<QrDetector> {
  const builtIn = (globalThis as { BarcodeDetector?: typeof Polyfill }).BarcodeDetector;
  if (builtIn && (await builtIn.getSupportedFormats()).includes("qr_code")) {
    return new builtIn({ formats: ["qr_code"] });
  }
  // Loaded only when needed, so tablets with the built-in detector never download it
  const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
  // Loads the reader now rather than at the first look, so a reader that can't start is reported
  // straight away instead of the camera silently reading nothing
  await prepareZXingModule({
    fireImmediately: true,
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith(".wasm") ? wasmUrl : prefix + path,
    },
  });
  return new BarcodeDetector({ formats: ["qr_code"] });
}

/**
 * Returns a check that says whether a read should be sent. The camera sees a card held up many
 * times a second, so the same code seen again within windowMs of the last time it was seen is
 * ignored: one card held up sends one scan, however long it stays in front of the camera.
 */
export function repeatFilter(windowMs: number): (code: string, nowMs: number) => boolean {
  let lastCode: string | null = null;
  let lastSeenMs = -Infinity;
  return (code, nowMs) => {
    const isRepeat = code === lastCode && nowMs - lastSeenMs < windowMs;
    lastCode = code;
    lastSeenMs = nowMs;
    return !isRepeat;
  };
}
