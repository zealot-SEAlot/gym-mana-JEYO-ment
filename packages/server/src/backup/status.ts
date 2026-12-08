// Is the cloud backup working? (U16, KTD13). Litestream runs as its own service and serves
// counters on http://127.0.0.1:9090/metrics (ops/litestream.yml). It has no "last upload" time,
// so the app reads its upload counter at every heartbeat and saves the time it last went up.
import { backupState } from "@jeyos/domain";

import type { GymDatabase } from "../db/client.ts";

// Where ops/litestream.yml tells Litestream to serve its counters, on this PC only
export const LITESTREAM_METRICS_URL = "http://127.0.0.1:9090/metrics";

// A day without an upload means the backup stopped. The heartbeat changes the file every five
// minutes, so a working backup uploads all night even while nobody uses the app
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

// One counter line, such as
// litestream_replica_operation_total{operation="PUT",replica_type="s3"} 42
const COUNTER = /^(litestream_replica_operation(?:_errors)?_total)\{([^}]*)\}\s+(\S+)/;

/**
 * How many uploads Litestream finished since it started: its PUT operations minus the failed
 * ones, added over every replica. Throws when the page holds no PUT counter at all.
 */
export function finishedUploads(metrics: string): number {
  let puts: number | null = null;
  let failed = 0;
  for (const line of metrics.split("\n")) {
    const match = COUNTER.exec(line.trim());
    if (match === null || !match[2]!.includes('operation="PUT"')) {
      continue;
    }
    const value = Number(match[3]);
    if (match[1] === "litestream_replica_operation_total") {
      puts = (puts ?? 0) + value;
    } else {
      failed += value;
    }
  }
  // Litestream shows the counter only after its first upload try
  if (puts === null) {
    throw new Error("Litestream's page has no upload counter yet");
  }
  return puts - failed;
}

/**
 * Makes the check the server runs at every heartbeat. readMetrics fetches Litestream's page.
 * The first reading only sets the starting count, since the app can't tell when those uploads
 * happened. After that, any change in a count above 0 means an upload finished: a higher count,
 * or a lower one because Litestream restarted and has uploaded since.
 * ponytail: the time saved is when the app looked, up to five minutes after the upload
 */
export function replicationCheck(db: GymDatabase, readMetrics: () => Promise<string>) {
  let previous: number | undefined;
  return async (now: Date): Promise<void> => {
    let uploads: number;
    try {
      uploads = finishedUploads(await readMetrics());
    } catch {
      // Litestream isn't running or hasn't uploaded yet. The time saved stays, and goes stale
      return;
    }
    if (previous !== undefined && uploads > 0 && uploads !== previous) {
      db.update(backupState).set({ replicatedAt: now.toISOString() }).run();
    }
    previous = uploads;
  };
}

/** What the System Status screen shows about the cloud backup. */
export function backupStatus(db: GymDatabase, now: Date) {
  const row = db.select().from(backupState).get();
  const replicatedAt = row?.replicatedAt ?? null;
  return {
    // No heartbeat yet means the bucket settings were never given to this PC (ops/BACKUP-RESTORE.md)
    setUp: row !== undefined,
    replicatedAt,
    stale: replicatedAt !== null && now.getTime() - Date.parse(replicatedAt) > STALE_AFTER_MS,
  };
}

export type BackupStatus = ReturnType<typeof backupStatus>;
