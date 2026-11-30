// The pre-update copy (KTD17, U20 step 2). With the services stopped, the release that is running
// copies both database files with SQLite's backup API, plus the photo folder, into a dated folder
// inside the data folder, and records the before snapshot next to them in copy.json. The copy is
// the way back when an update goes wrong. It holds member data, erased members' too, so each copy
// is deleted 14 days after its release is confirmed (R62).
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

import { manilaDate } from "@jeyos/shared";
import { drizzle } from "drizzle-orm/better-sqlite3";

import type { Config } from "../config.ts";
import { openDatabase } from "../db/client.ts";
import { refuseNewerSchema } from "./schema-version.ts";
import { snapshot } from "./snapshot.ts";
import type { Snapshot } from "./snapshot.ts";

/** Where the data lives. The copy holds the same files under the same names. */
export type DataFiles = Pick<
  Config,
  "gymDbFile" | "localOnlyDbFile" | "photosDir" | "updateCopiesDir"
>;

/** Each database file's migrations folder, for the schema version checks. */
export interface MigrationFolders {
  gym: string;
  localOnly: string;
}

/** What copy.json holds. Both releases read it, so keep its fields stable. */
export interface CopyRecord {
  takenAt: string;
  /** The Manila day the snapshots cover the 90 days up to */
  manilaDate: string;
  /** The release that took the copy and recorded the before snapshot */
  release: string;
  before: Snapshot;
  /** Set once the new release's upgrade passes */
  after?: Snapshot;
  /** Set by the confirm command; the copy is deleted 14 days later */
  confirmedAt?: string;
}

const RECORD = "copy.json";
const KEEP_DAYS = 14;

/**
 * Takes the copy and the before snapshot. Run by the release that made the database, so the
 * before snapshot comes from the code that has been running (KTD17): a database at another
 * schema version is refused. Returns the copy's folder.
 */
export async function takePreUpdateCopy(
  files: DataFiles,
  migrations: MigrationFolders,
  release: string,
  now: Date,
): Promise<string> {
  const gym = openDatabase(files.gymDbFile);
  const localOnly = openDatabase(files.localOnlyDbFile);
  try {
    for (const [client, folder] of [
      [gym, migrations.gym],
      [localOnly, migrations.localOnly],
    ] as const) {
      const { database, release: ours } = refuseNewerSchema(client, folder);
      if (database !== ours) {
        throw new Error(
          `${client.name} has schema version ${database}, but this release's is ${ours}. ` +
            "Take the copy from the release that is running now",
        );
      }
    }
    // A dated folder name Windows accepts: no colons, and it sorts oldest first
    const folder = join(files.updateCopiesDir, now.toISOString().replace(/[:.]/g, "-"));
    mkdirSync(folder, { recursive: true });
    // The backup API copies a consistent database even if something else had it open
    await gym.backup(join(folder, basename(files.gymDbFile)));
    await localOnly.backup(join(folder, basename(files.localOnlyDbFile)));
    if (existsSync(files.photosDir)) {
      cpSync(files.photosDir, join(folder, "photos"), { recursive: true });
    }
    const day = manilaDate(now);
    writeCopyRecord(folder, {
      takenAt: now.toISOString(),
      manilaDate: day,
      release,
      before: snapshot(drizzle({ client: gym }), day),
    });
    return folder;
  } finally {
    // Windows can't copy or replace a database file that is still open
    gym.close();
    localOnly.close();
  }
}

export function readCopyRecord(folder: string): CopyRecord {
  return JSON.parse(readFileSync(join(folder, RECORD), "utf8")) as CopyRecord;
}

export function writeCopyRecord(folder: string, record: CopyRecord): void {
  writeFileSync(join(folder, RECORD), `${JSON.stringify(record, null, 2)}\n`);
}

/** Every copy, oldest first. None when no update has run yet. */
export function listCopies(updateCopiesDir: string): { folder: string; record: CopyRecord }[] {
  if (!existsSync(updateCopiesDir)) {
    return [];
  }
  return readdirSync(updateCopiesDir)
    .sort()
    .map((name) => join(updateCopiesDir, name))
    .filter((folder) => existsSync(join(folder, RECORD)))
    .map((folder) => ({ folder, record: readCopyRecord(folder) }));
}

/**
 * Puts the copy back in place of the data, with the services stopped. The database files' side
 * logs (-wal and -shm) are deleted first: left behind, SQLite would replay them into the copy.
 */
export function restoreCopy(files: DataFiles, folder: string): void {
  for (const file of [files.gymDbFile, files.localOnlyDbFile]) {
    for (const part of [file, `${file}-wal`, `${file}-shm`]) {
      rmSync(part, { force: true });
    }
    cpSync(join(folder, basename(file)), file);
  }
  rmSync(files.photosDir, { recursive: true, force: true });
  if (existsSync(join(folder, "photos"))) {
    cpSync(join(folder, "photos"), files.photosDir, { recursive: true });
  }
}

/**
 * The release lead confirms the new release once its checks pass. Every copy not yet confirmed
 * counts from now, including one left by a release that was rolled back. Returns how many.
 */
export function confirmCopies(updateCopiesDir: string, now: Date): number {
  const unconfirmed = listCopies(updateCopiesDir).filter(
    ({ record }) => record.confirmedAt === undefined,
  );
  for (const { folder, record } of unconfirmed) {
    writeCopyRecord(folder, { ...record, confirmedAt: now.toISOString() });
  }
  return unconfirmed.length;
}

/** Deletes every copy confirmed 14 or more days ago. Returns the deleted folders. */
export function removeExpiredCopies(updateCopiesDir: string, now: Date): string[] {
  const cutoff = now.getTime() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  const expired = listCopies(updateCopiesDir)
    .filter(
      ({ record }) => record.confirmedAt !== undefined && Date.parse(record.confirmedAt) <= cutoff,
    )
    .map(({ folder }) => folder);
  for (const folder of expired) {
    rmSync(folder, { recursive: true, force: true });
  }
  return expired;
}
