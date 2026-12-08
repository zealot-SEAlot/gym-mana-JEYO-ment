import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { registerMember } from "../members/members.service.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { writeCopyRecord } from "./pre-update-copy.ts";
import { releaseSchemaVersion } from "./schema-version.ts";
import { syncedFolder, systemStatus } from "./system-status.ts";
import { THIS_RELEASE_MIGRATIONS } from "./test-migrations.ts";
import { THIS_RELEASE } from "./this-release.ts";

const OWNER = { accountId: 1, displayName: "Jeyo" } as const;
// 10 AM in Manila
const NOW = new Date("2026-11-30T10:00:00+08:00");

describe("syncedFolder", () => {
  it.each([
    ["C:\\Users\\ana\\OneDrive\\Documents\\JeyosData", "OneDrive"],
    ["C:\\Users\\ana\\OneDrive - School\\JeyosData", "OneDrive - School"],
    ["/home/ana/Dropbox/jeyos", "Dropbox"],
    ["G:\\Google Drive\\jeyos", "Google Drive"],
  ])("finds the synced folder in %s", (path, folder) => {
    expect(syncedFolder(path)).toBe(folder);
  });

  it("finds none in the data folder the install guide uses", () => {
    expect(syncedFolder("C:\\JeyosData")).toBeNull();
  });
});

describe("systemStatus", () => {
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let folder: string;

  beforeEach(() => {
    ({ db: gym, localOnlyDb: localOnly } = openTestDatabase());
    folder = mkdtempSync(join(tmpdir(), "jeyos-status-test-"));
  });

  afterEach(() => {
    gym.$client.close();
    localOnly.$client.close();
    rmSync(folder, { recursive: true, force: true });
  });

  // A member registered a month ago, with a carried-over expiry when one is given
  function member(name: string, expiresOn?: string): void {
    const { id } = registerMember(
      gym,
      localOnly,
      registerMemberSchema.parse({
        name,
        phone: "09171234567",
        email: "",
        consentTextVersion: CONSENT_TEXT.version,
        storeOnGymPc: true,
        onlineBackup: true,
        reminders: false,
      }),
      OWNER,
      new Date("2026-11-01T10:00:00+08:00"),
    );
    if (expiresOn !== undefined) {
      carryOverExpiry(gym, id, expiresOn, OWNER, new Date("2026-11-01T10:00:00+08:00"));
    }
  }

  const status = (dataDir: string, certFile = join(folder, "no-cert.crt")) =>
    systemStatus(
      gym,
      localOnly,
      { dataDir, certFile, updateCopiesDir: join(folder, "update-copies") },
      NOW,
    );

  it("warns when the data folder is inside a OneDrive folder, and shows the certificate expiry date", () => {
    const certFile = join(folder, "server.crt");
    // A throwaway certificate that lasts 30 days, made with OpenSSL (Git for Windows ships it)
    // and deleted afterwards
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-nodes",
        "-days",
        "30",
        "-subj",
        "/CN=localhost",
        "-keyout",
        join(folder, "server.key"),
        "-out",
        certFile,
      ],
      { stdio: "ignore" },
    );
    const dataDir = join(folder, "OneDrive", "JeyosData");
    mkdirSync(dataDir, { recursive: true });

    const shown = status(dataDir, certFile);

    expect(shown.dataFolder).toEqual({ path: dataDir, syncedFolder: "OneDrive" });
    // OpenSSL counts the 30 days from now, not from the test's pretend time
    const expires = Date.parse(shown.certificateExpiresAt ?? "");
    expect(expires - Date.now()).toBeGreaterThan(29 * 24 * 60 * 60 * 1000);
    expect(expires - Date.now()).toBeLessThanOrEqual(30 * 24 * 60 * 60 * 1000);
  });

  it("shows the release, the schema versions, and the member totals by status", () => {
    member("Ana Cruz", "2027-01-31");
    member("Ben Reyes", "2026-12-03");
    member("Cara Lim", "2026-11-15");
    member("Dino Santos");

    const shown = status("C:\\JeyosData");

    expect(shown).toMatchObject({
      appVersion: THIS_RELEASE.version,
      schemaVersion: {
        gym: releaseSchemaVersion(THIS_RELEASE_MIGRATIONS.gym),
        localOnly: releaseSchemaVersion(THIS_RELEASE_MIGRATIONS.localOnly),
      },
      certificateExpiresAt: null,
      dataFolder: { path: "C:\\JeyosData", syncedFolder: null },
      lastUpdateCopy: null,
      // No bucket settings, so no heartbeat yet (U16)
      backup: { setUp: false, replicatedAt: null, stale: false },
      // A member who was never active counts as expired, as the door treats them (R17)
      members: { active: 1, expiring_soon: 1, expired: 2 },
    });
  });

  it("shows the clock as fine, then as behind when the PC reads earlier than the latest record", () => {
    expect(status("C:\\JeyosData").clock).toEqual({
      now: NOW.toISOString(),
      latestEnteredAt: null,
      behind: false,
      confirmedAt: null,
    });

    gym.$client.exec("UPDATE system_state SET latest_entered_at = '2026-12-25T02:00:00.000Z'");

    expect(status("C:\\JeyosData").clock).toMatchObject({ behind: true });
  });

  it("shows the newest update copy, and whether its release was confirmed", () => {
    const copies = join(folder, "update-copies");
    const record = {
      manilaDate: "2026-11-29",
      release: "0.0.9",
      before: {},
    };
    for (const [name, takenAt] of [
      ["2026-11-01T13-00-00-000Z", "2026-11-01T13:00:00.000Z"],
      ["2026-11-29T13-00-00-000Z", "2026-11-29T13:00:00.000Z"],
    ] as const) {
      mkdirSync(join(copies, name), { recursive: true });
      writeCopyRecord(join(copies, name), { ...record, takenAt, after: {} });
    }

    expect(status("C:\\JeyosData").lastUpdateCopy).toEqual({
      takenAt: "2026-11-29T13:00:00.000Z",
      release: "0.0.9",
      upgraded: true,
      confirmedAt: null,
    });
  });
});
