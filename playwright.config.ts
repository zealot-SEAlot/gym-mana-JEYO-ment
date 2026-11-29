import { defineConfig, devices } from "@playwright/test";

import { FAKE_CAMERA_VIDEO } from "./e2e/fake-camera.ts";

const PORT = 4173;

export default defineConfig({
  testDir: "e2e",
  // A test.only left in a spec would silently skip every other test in CI
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Keep a step-by-step recording of each failed test; open it with `npx playwright show-trace`
    trace: "retain-on-failure",
  },
  // Writes the fake camera's video (U22) before any browser opens
  globalSetup: "./e2e/fake-camera.ts",
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Full Chromium in headless mode: the smaller headless-only build has no camera at all,
        // not even a fake one
        channel: "chromium",
        // The door page may use the camera without anyone pressing "Allow"
        permissions: ["camera"],
        launchOptions: {
          // A pretend camera that plays a member card's QR code (e2e/fake-camera.ts)
          args: [
            "--use-fake-device-for-media-stream",
            `--use-file-for-fake-video-capture=${FAKE_CAMERA_VIDEO}`,
          ],
        },
      },
    },
  ],
  webServer: {
    // Test the built page, the way the gym PC will serve it, not the development server
    command: `npm run build --workspace @jeyos/client && npm run preview --workspace @jeyos/client -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    // Never reuse a server that is already running, since it may be showing an old build
    reuseExistingServer: false,
  },
});
