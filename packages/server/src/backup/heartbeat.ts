// The heartbeat (U16, KTD13): the gym PC writes the time into the gym database every five
// minutes. Litestream copies it to the bucket with the rest of the file, and U17's publish job
// copies it into the online copy, so "last updated" there shows how old the copy really is. It
// also means the file changes even on a quiet night, so a working backup always has something
// new to upload and never looks stale (backup/status.ts).
import { backupState } from "@jeyos/domain";

import type { GymDatabase } from "../db/client.ts";

export const HEARTBEAT_EVERY_MS = 5 * 60 * 1000;

/** Writes now as the newest heartbeat, making the one row the first time. */
export function writeHeartbeat(db: GymDatabase, now: Date): void {
  const heartbeatAt = now.toISOString();
  db.insert(backupState)
    .values({ id: 1, heartbeatAt })
    .onConflictDoUpdate({ target: backupState.id, set: { heartbeatAt } })
    .run();
}

/** The newest heartbeat as UTC text, or null when the cloud backup never ran on this PC. */
export function latestHeartbeat(db: GymDatabase): string | null {
  return db.select({ at: backupState.heartbeatAt }).from(backupState).get()?.at ?? null;
}

/**
 * What the server does every five minutes once the bucket is set up: check whether Litestream
 * uploaded since last time, write the heartbeat, and mirror the photos. A failure is logged and
 * tried again next time, so one bad minute of internet never stops the app.
 */
export function cloudBackupTick(
  db: GymDatabase,
  checkReplication: (now: Date) => Promise<void>,
  syncPhotos: () => Promise<{ uploaded: number; deleted: number }>,
  log: Pick<Console, "log" | "error">,
) {
  return async (now: Date): Promise<void> => {
    // Checked before the heartbeat, so the count compares with the last five minutes
    await checkReplication(now);
    try {
      writeHeartbeat(db, now);
      const { uploaded, deleted } = await syncPhotos();
      if (uploaded + deleted > 0) {
        log.log(`Photo backup: uploaded ${String(uploaded)}, deleted ${String(deleted)}`);
      }
    } catch (error) {
      log.error(`Cloud backup step failed, trying again in five minutes: ${String(error)}`);
    }
  };
}
