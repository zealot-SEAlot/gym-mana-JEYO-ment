// The heartbeat row and the five-minute cloud backup step (U16, KTD13).
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { cloudBackupTick, latestHeartbeat, writeHeartbeat } from "./heartbeat.ts";

describe("heartbeat", () => {
  let sqlite: Database.Database;
  let db: GymDatabase;

  beforeEach(() => {
    ({ sqlite, db } = openTestDatabase());
  });

  afterEach(() => {
    sqlite.close();
  });

  it("is empty until the first heartbeat, then keeps only the newest", () => {
    expect(latestHeartbeat(db)).toBeNull();

    writeHeartbeat(db, new Date("2026-12-07T02:00:00.000Z"));
    writeHeartbeat(db, new Date("2026-12-07T02:05:00.000Z"));

    expect(latestHeartbeat(db)).toBe("2026-12-07T02:05:00.000Z");
    expect(sqlite.prepare("SELECT count(*) AS rows FROM backup_state").get()).toEqual({ rows: 1 });
  });

  it("can never hold a second row", () => {
    expect(() =>
      sqlite.exec("INSERT INTO backup_state (id, heartbeat_at) VALUES (2, '2026-12-07T02:00Z')"),
    ).toThrow("CHECK constraint failed: backup_state_one_row");
  });

  describe("cloudBackupTick", () => {
    const NOW = new Date("2026-12-07T02:00:00.000Z");
    const log = { log: vi.fn(), error: vi.fn() };

    beforeEach(() => {
      log.log.mockReset();
      log.error.mockReset();
    });

    it("checks the upload count before writing the heartbeat, then mirrors the photos", async () => {
      const seen: (string | null)[] = [];
      const tick = cloudBackupTick(
        db,
        async () => {
          seen.push(latestHeartbeat(db));
          await Promise.resolve();
        },
        () => Promise.resolve({ uploaded: 2, deleted: 1 }),
        log,
      );

      await tick(NOW);

      // The check ran first, so it saw no heartbeat yet
      expect(seen).toEqual([null]);
      expect(latestHeartbeat(db)).toBe(NOW.toISOString());
      expect(log.log).toHaveBeenCalledWith("Photo backup: uploaded 2, deleted 1");
    });

    it("stays quiet when no photo changed", async () => {
      await cloudBackupTick(
        db,
        () => Promise.resolve(),
        () => Promise.resolve({ uploaded: 0, deleted: 0 }),
        log,
      )(NOW);

      expect(log.log).not.toHaveBeenCalled();
    });

    it("logs a failed photo upload and keeps the heartbeat, to try again in five minutes", async () => {
      await cloudBackupTick(
        db,
        () => Promise.resolve(),
        () => Promise.reject(new Error("getaddrinfo ENOTFOUND s3.example.test")),
        log,
      )(NOW);

      expect(latestHeartbeat(db)).toBe(NOW.toISOString());
      expect(log.error).toHaveBeenCalledWith(
        "Cloud backup step failed, trying again in five minutes: Error: getaddrinfo ENOTFOUND s3.example.test",
      );
    });
  });
});
