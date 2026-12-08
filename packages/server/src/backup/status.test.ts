// Reading Litestream's counters and deciding whether the cloud backup is stale (U16, KTD13).
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import {
  cloudBackupTick,
  HEARTBEAT_EVERY_MS,
  latestHeartbeat,
  writeHeartbeat,
} from "./heartbeat.ts";
import { backupStatus, finishedUploads, replicationCheck } from "./status.ts";

// Litestream's page, as its metrics reference lists the counters, with the lines it adds around them
function metrics(puts: number, failed = 0): string {
  return [
    "# HELP litestream_replica_operation_total The number of replica operations performed",
    "# TYPE litestream_replica_operation_total counter",
    `litestream_replica_operation_total{operation="GET",replica_type="s3"} 9`,
    `litestream_replica_operation_total{operation="PUT",replica_type="s3"} ${String(puts)}`,
    `litestream_replica_operation_errors_total{code="RequestTimeout",operation="PUT",replica_type="s3"} ${String(failed)}`,
    `litestream_replica_operation_errors_total{code="NoSuchKey",operation="GET",replica_type="s3"} 4`,
    'litestream_db_size{db="C:\\\\JeyosData\\\\gym.db"} 4096',
  ].join("\n");
}

const at = (manila: string) => new Date(`${manila}+08:00`);

describe("finishedUploads", () => {
  it("counts the PUT operations less the failed ones, ignoring other operations", () => {
    expect(finishedUploads(metrics(42, 2))).toBe(40);
  });

  it("refuses a page with no upload counter, such as before Litestream's first upload", () => {
    expect(() => finishedUploads('litestream_db_size{db="gym.db"} 4096\n')).toThrow(
      "no upload counter",
    );
  });
});

describe("backup status", () => {
  let sqlite: Database.Database;
  let db: GymDatabase;
  let page: () => Promise<string>;

  beforeEach(() => {
    ({ sqlite, db } = openTestDatabase());
    page = () => Promise.resolve(metrics(0));
  });

  afterEach(() => {
    sqlite.close();
  });

  // Reads whatever page the test sets at the moment
  const check = () => replicationCheck(db, () => page());

  it("is not set up until the first heartbeat", () => {
    expect(backupStatus(db, at("2026-12-07T10:00"))).toEqual({
      setUp: false,
      replicatedAt: null,
      stale: false,
    });
    writeHeartbeat(db, at("2026-12-07T10:00"));
    expect(backupStatus(db, at("2026-12-07T10:00"))).toEqual({
      setUp: true,
      replicatedAt: null,
      stale: false,
    });
  });

  it("saves the time only when the count changes after the first reading", async () => {
    writeHeartbeat(db, at("2026-12-07T10:00"));
    const run = check();
    page = () => Promise.resolve(metrics(5));

    // The first reading can't say when those five happened
    await run(at("2026-12-07T10:00"));
    expect(backupStatus(db, at("2026-12-07T10:00")).replicatedAt).toBeNull();

    // No change: nothing uploaded
    await run(at("2026-12-07T10:05"));
    expect(backupStatus(db, at("2026-12-07T10:05")).replicatedAt).toBeNull();

    page = () => Promise.resolve(metrics(6));
    await run(at("2026-12-07T10:10"));
    expect(backupStatus(db, at("2026-12-07T10:10")).replicatedAt).toBe(
      at("2026-12-07T10:10").toISOString(),
    );

    // A failed upload raises the PUT count and the failure count together: no new time
    page = () => Promise.resolve(metrics(7, 1));
    await run(at("2026-12-07T10:15"));
    expect(backupStatus(db, at("2026-12-07T10:15")).replicatedAt).toBe(
      at("2026-12-07T10:10").toISOString(),
    );

    // Litestream restarted, so its count went back down, and it has uploaded twice since
    page = () => Promise.resolve(metrics(2));
    await run(at("2026-12-07T10:20"));
    expect(backupStatus(db, at("2026-12-07T10:20")).replicatedAt).toBe(
      at("2026-12-07T10:20").toISOString(),
    );
  });

  it("with the gym PC online but idle overnight, the backup is not stale in the morning", async () => {
    // Pretend Litestream: one more upload whenever the file changed since it last looked
    let uploads = 0;
    let lastSeen: string | null = null;
    page = () => {
      const heartbeat = latestHeartbeat(db);
      if (heartbeat !== lastSeen) {
        uploads += 1;
        lastSeen = heartbeat;
      }
      return Promise.resolve(metrics(uploads));
    };
    const tick = cloudBackupTick(
      db,
      check(),
      () => Promise.resolve({ uploaded: 0, deleted: 0 }),
      console,
    );

    // Closing at 9 PM; nobody records anything until 7 AM. Only the heartbeat changes the file
    for (
      let now = at("2026-12-07T21:00").getTime();
      now <= at("2026-12-08T07:00").getTime();
      now += HEARTBEAT_EVERY_MS
    ) {
      await tick(new Date(now));
    }

    expect(backupStatus(db, at("2026-12-08T07:00"))).toEqual({
      setUp: true,
      replicatedAt: at("2026-12-08T07:00").toISOString(),
      stale: false,
    });
  });

  it("warns once there has been no upload for 24 hours", async () => {
    writeHeartbeat(db, at("2026-12-07T10:00"));
    const run = check();
    await run(at("2026-12-07T10:00"));
    page = () => Promise.resolve(metrics(1));
    await run(at("2026-12-07T10:05"));

    // The internet goes down: Litestream can't upload, and later the app can't reach it either
    page = () => Promise.reject(new Error("fetch failed"));
    await run(at("2026-12-08T09:00"));

    expect(backupStatus(db, at("2026-12-08T10:05")).stale).toBe(false);
    expect(backupStatus(db, at("2026-12-08T10:06"))).toEqual({
      setUp: true,
      replicatedAt: at("2026-12-07T10:05").toISOString(),
      stale: true,
    });
  });
});
