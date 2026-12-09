// The owner's System Status screen (U20 step 5, Operational Notes): the one place to check after an
// install, an update, or a power cut. Mounted at /api/system-status, owner only.
import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";

import { systemState } from "@jeyos/domain";
import { manilaDate, MEMBERSHIP_STATUSES } from "@jeyos/shared";
import type { MembershipStatus } from "@jeyos/shared";
import express from "express";
import type { Router } from "express";

import { allow } from "../auth/guard.ts";
import { backupStatus } from "../backup/status.ts";
import type { Config } from "../config.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { listMembers } from "../members/members.service.ts";
import { listCopies } from "./pre-update-copy.ts";
import { databaseSchemaVersion } from "./schema-version.ts";
import { THIS_RELEASE } from "./this-release.ts";

export type StatusFiles = Pick<Config, "dataDir" | "certFile" | "updateCopiesDir">;

// Folder names the common sync programs give their folders, such as "OneDrive - School" or
// "Dropbox". Syncing a database while the app writes to it can break it (Risks table, U14).
// ponytail: matches folder names only, so a sync folder renamed to something else isn't caught
const SYNCED = /^(onedrive|dropbox|google ?drive|icloud ?drive)\b/i;

/** The synced folder the path sits inside, such as "OneDrive", or null. */
export function syncedFolder(path: string): string | null {
  return path.split(/[\\/]/).find((part) => SYNCED.test(part)) ?? null;
}

// The date the gym PC's certificate stops working, or null when the file can't be read
function certificateExpiry(certFile: string): string | null {
  try {
    return new X509Certificate(readFileSync(certFile)).validToDate.toISOString();
  } catch {
    return null;
  }
}

/** Everything the screen shows, read fresh each time. */
export function systemStatus(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  files: StatusFiles,
  now: Date,
) {
  const clock = gym.select().from(systemState).get();
  const latestEnteredAt = clock?.latestEnteredAt ?? null;
  const today = manilaDate(now);
  // The same members and statuses the Members screen shows today (R10)
  const members = Object.fromEntries(MEMBERSHIP_STATUSES.map((status) => [status, 0])) as Record<
    MembershipStatus,
    number
  >;
  for (const member of listMembers(gym, localOnly, today)) {
    members[member.status] += 1;
  }
  const lastCopy = listCopies(files.updateCopiesDir).at(-1)?.record;
  return {
    appVersion: THIS_RELEASE.version,
    schemaVersion: {
      gym: databaseSchemaVersion(gym.$client),
      localOnly: databaseSchemaVersion(localOnly.$client),
    },
    // Read only: the owner fixes a clock that is behind on the Clock screen (KTD7, R56)
    clock: {
      now: now.toISOString(),
      latestEnteredAt,
      // The PC reads earlier than the latest saved record, so new records are refused
      behind: latestEnteredAt !== null && latestEnteredAt > now.toISOString(),
      confirmedAt: clock?.clockConfirmedAt ?? null,
    },
    certificateExpiresAt: certificateExpiry(files.certFile),
    dataFolder: {
      path: files.dataDir,
      syncedFolder: syncedFolder(files.dataDir),
    },
    lastUpdateCopy:
      lastCopy === undefined
        ? null
        : {
            takenAt: lastCopy.takenAt,
            release: lastCopy.release,
            upgraded: lastCopy.after !== undefined,
            confirmedAt: lastCopy.confirmedAt ?? null,
          },
    // The cloud backup's last upload, and whether it is a day old (U16)
    backup: backupStatus(gym, now),
    members,
  };
}

export type SystemStatus = ReturnType<typeof systemStatus>;

/** GET /: the status, for the owner only. It shows where the data lives and the member totals. */
export function systemStatusRouter(
  gym: GymDatabase,
  localOnly: LocalOnlyDatabase,
  files: StatusFiles,
): Router {
  const router = express.Router();
  router.get("/", allow("owner"), (_request, response) => {
    response.json(systemStatus(gym, localOnly, files, new Date()));
  });
  return router;
}
