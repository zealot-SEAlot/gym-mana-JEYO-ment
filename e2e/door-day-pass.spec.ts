// A walk-in's day-pass request in a real Chromium against the built client (U24, AE17). As in
// door-scan.spec.ts, Playwright answers the /api requests. What only a real browser can show is
// checked here: the tablet's camera takes the receipt photo, and it goes out as a JPEG in the form.
import { expect, test } from "@playwright/test";

test("photographs the receipt, sends the request, and shows the pass once approved", async ({
  page,
}) => {
  let status = "waiting";
  let form: Buffer = Buffer.alloc(0);
  await page.route("**/api/devices/this", (route) =>
    route.fulfill({ json: { deviceId: 1, csrfToken: "csrf-door" } }),
  );
  await page.route("**/api/approvals/day-passes/price", (route) =>
    route.fulfill({ json: { priceCentavos: 10000 } }),
  );
  await page.route("**/api/approvals/day-passes", (route) => {
    form = route.request().postDataBuffer() ?? form;
    return route.fulfill({ status: 201, json: { id: 7 } });
  });
  await page.route("**/api/approvals/day-passes/7", (route) =>
    route.fulfill({
      json: {
        status,
        rejectionReason: null,
        validOn: status === "approved" ? "2026-11-30" : null,
      },
    }),
  );
  await page.route("**/api/approvals/day-passes/7/qr.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>',
    }),
  );
  // The fake camera also holds up a member card, which the scan screen reads
  await page.route("**/api/check-ins/scan", (route) =>
    route.fulfill({ json: { accepted: true, reason: null, name: null, photo: null } }),
  );

  await page.goto("/door");
  await page.getByRole("button", { name: /^Buy a day pass/ }).click();
  await expect(page.getByText("₱100.00")).toBeVisible();
  await page.getByRole("textbox", { name: /Reference number/ }).fill("1023 456");
  // The button does nothing until the camera's first picture, so try until it takes one
  await expect(async () => {
    await page.getByRole("button", { name: "Take the photo" }).click({ timeout: 500 });
    await expect(page.getByRole("img", { name: "Your receipt photo" })).toBeVisible({
      timeout: 500,
    });
  }).toPass();
  await expect(page.getByLabel("Camera")).toBeHidden();
  await page.getByRole("button", { name: "Send to the front desk" }).click();

  await expect(page.getByText(/^Day pass requested/)).toBeVisible();
  expect(form.includes("1023 456")).toBe(true);
  // The first bytes of every JPEG file
  expect(form.includes(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true);

  status = "approved";
  await expect(page.getByRole("heading", { name: "Your day pass" })).toBeVisible();
  await expect(page.getByRole("img", { name: "QR code for your day pass" })).toBeVisible();
});
