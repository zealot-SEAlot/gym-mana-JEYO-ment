import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { readConfig } from "./config.ts";

// An absolute path on both Windows and Linux test machines
const dataDir = join(process.cwd(), "gym-data");

describe("readConfig", () => {
  it("refuses to start without a data folder", () => {
    expect(() => readConfig({})).toThrow("JEYOS_DATA_DIR");
  });

  it("refuses a relative data folder path", () => {
    expect(() => readConfig({ JEYOS_DATA_DIR: "gym-data" })).toThrow("JEYOS_DATA_DIR");
  });

  it("uses port 443 when none is set", () => {
    expect(readConfig({ JEYOS_DATA_DIR: dataDir }).port).toBe(443);
  });

  it.each(["0", "65536", "80.5", "https"])("refuses port %s", (port) => {
    expect(() => readConfig({ JEYOS_DATA_DIR: dataDir, JEYOS_PORT: port })).toThrow("JEYOS_PORT");
  });

  it("keeps the certificate, its key, the setup secret, the photos, both databases, and the update copies inside the data folder", () => {
    const config = readConfig({ JEYOS_DATA_DIR: dataDir, JEYOS_PORT: "8443" });

    expect(config.port).toBe(8443);
    expect(config.certFile).toBe(join(dataDir, "tls", "server.crt"));
    expect(config.keyFile).toBe(join(dataDir, "tls", "server.key"));
    expect(config.setupSecretFile).toBe(join(dataDir, "setup-secret.txt"));
    expect(config.photosDir).toBe(join(dataDir, "photos"));
    expect(config.gymDbFile).toBe(join(dataDir, "gym.db"));
    expect(config.localOnlyDbFile).toBe(join(dataDir, "local-only.db"));
    expect(config.updateCopiesDir).toBe(join(dataDir, "update-copies"));
    expect(config.publishKeyFile).toBe(join(dataDir, "publish-signing-key.pem"));
  });

  it("publishes nothing until a publish folder is set, and refuses a relative one (U17)", () => {
    expect(readConfig({ JEYOS_DATA_DIR: dataDir }).publishFolder).toBeNull();
    const publishFolder = join(process.cwd(), "bucket");
    expect(
      readConfig({ JEYOS_DATA_DIR: dataDir, JEYOS_PUBLISH_FOLDER: publishFolder }).publishFolder,
    ).toBe(publishFolder);
    expect(() => readConfig({ JEYOS_DATA_DIR: dataDir, JEYOS_PUBLISH_FOLDER: "bucket" })).toThrow(
      "JEYOS_PUBLISH_FOLDER",
    );
  });

  it("keeps insights demo mode off unless it is set to on (R33)", () => {
    expect(readConfig({ JEYOS_DATA_DIR: dataDir }).insightsDemoMode).toBe(false);
    expect(
      readConfig({ JEYOS_DATA_DIR: dataDir, JEYOS_INSIGHTS_DEMO: "off" }).insightsDemoMode,
    ).toBe(false);
    expect(
      readConfig({ JEYOS_DATA_DIR: dataDir, JEYOS_INSIGHTS_DEMO: "on" }).insightsDemoMode,
    ).toBe(true);
  });

  it("refuses a demo mode that is neither on nor off", () => {
    expect(() => readConfig({ JEYOS_DATA_DIR: dataDir, JEYOS_INSIGHTS_DEMO: "yes" })).toThrow(
      "JEYOS_INSIGHTS_DEMO",
    );
  });
});
