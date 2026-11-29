// The door scan page in a real Chromium against the built client (U22, KTD4). This test run has no
// gym PC server, only the built page, so Playwright itself answers the door's two /api requests.
// The camera is Chromium's fake one, playing the QR video e2e/fake-camera.ts wrote.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { MEMBER_CODE } from "./fake-camera.ts";

// Stands in for the gym PC: says this tablet is paired, and answers every scan with the given
// result. Returns the scans the page sent, in order
async function pretendGymPc(page: Page, result: object): Promise<unknown[]> {
  const scans: unknown[] = [];
  await page.route("**/api/devices/this", (route) =>
    route.fulfill({ json: { deviceId: 1, csrfToken: "csrf-door" } }),
  );
  await page.route("**/api/check-ins/scan", (route) => {
    scans.push(route.request().postDataJSON());
    return route.fulfill({ json: result });
  });
  return scans;
}

test("the camera reads a member card, the door shows the result, then clears it", async ({
  page,
  baseURL,
}) => {
  const scans = await pretendGymPc(page, {
    accepted: true,
    reason: null,
    name: "Maria Santos",
    photo: null,
  });
  const addresses: string[] = [];
  page.on("request", (request) => addresses.push(request.url()));

  await page.goto("/door");

  const result = page.getByRole("status");
  // Loading the QR reader and the camera's first pictures take a moment
  await expect(result).toContainText("Maria Santos", { timeout: 15_000 });
  await expect(result).toContainText("Welcome!");
  // Gone after 5 seconds, so the next person in line doesn't see it
  await expect(result).toBeEmpty({ timeout: 7_000 });
  // The card stayed in front of the camera the whole time and sent one scan
  expect(scans).toEqual([{ scannedValue: MEMBER_CODE }]);
  // Everything, the QR reader's WebAssembly file included, came from the page's own server, so
  // scanning works with the gym's internet down (KTD4)
  expect(addresses.filter((address) => !address.startsWith(`${baseURL}/`))).toEqual([]);
  const builtIn = await page.evaluate(
    "'BarcodeDetector' in window && BarcodeDetector.getSupportedFormats().then((f) => f.includes('qr_code'))",
  );
  if (builtIn !== true) {
    expect(addresses.some((address) => /\/assets\/zxing_reader-[\w-]+\.wasm$/.test(address))).toBe(
      true,
    );
  }
});

test("with the camera blocked, a keyboard-style scanner still works", async ({ page }) => {
  const scans = await pretendGymPc(page, {
    accepted: false,
    reason: "expired",
    name: "Juan Dela Cruz",
    photo: null,
  });
  // As if someone pressed "Block" on the browser's camera question
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });

  await page.goto("/door");
  await expect(page.getByRole("alert")).toHaveText(/^The camera is blocked\./);
  // The scanner types the code and presses Enter
  await page.keyboard.type("FEDCBA9876543210FEDCBA9876543210");
  await page.keyboard.press("Enter");

  const result = page.getByRole("status");
  await expect(result).toContainText("Juan Dela Cruz");
  await expect(result).toContainText(
    "Your membership has expired. Please renew at the front desk.",
  );
  expect(scans).toEqual([{ scannedValue: "FEDCBA9876543210FEDCBA9876543210" }]);
});
