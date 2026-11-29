import { expect, test } from "@playwright/test";

// Proves Playwright can build the client, serve it, and open it in Chromium. The door scan test is
// door-scan.spec.ts (U22)
test("the home page shows the gym's name", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jeyo's Hardhit Fitness Center");
});
