// The upgrade command (KTD17, U20 step 3), run by the new release with the services stopped,
// after the running release took the pre-update copy. It follows the release diagram in the plan:
// apply every new migration in one transaction, run SQLite's foreign-key and integrity checks,
// record the after snapshot, and compare it with the before snapshot. Any failed check, or any
// difference missing from the release's intended-changes list, puts the copy back.
//
// How drizzle-kit 0.31 rebuilds a SQLite table (U20 step 6): a change SQLite's ALTER TABLE can't
// make, like making a column nullable, becomes "PRAGMA foreign_keys=OFF", a new __new_<table>,
// a copy of every row, DROP TABLE, a rename, and "PRAGMA foreign_keys=ON". drizzle-orm 0.45 runs
// all new migrations inside one BEGIN ... COMMIT, and SQLite ignores foreign_keys inside a
// transaction, so the checks stay on: dropping a table that other rows point at fails, and the
// whole upgrade rolls back. DROP TABLE also deletes the table's hand-written triggers (the clock
// guard and the audit triggers in 0001_triggers), and the rebuild never re-creates them. A
// migration that rebuilds a table must add its triggers again by hand. The migrations test and
// the clock guard test fail when one is missing.
import type Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import { openDatabase } from "../db/client.ts";
import { listCopies, restoreCopy, writeCopyRecord } from "./pre-update-copy.ts";
import type { DataFiles, MigrationFolders } from "./pre-update-copy.ts";
import { refuseNewerSchema } from "./schema-version.ts";
import { snapshot, unexpectedDifferences } from "./snapshot.ts";
import type { IntendedChange, Snapshot } from "./snapshot.ts";

export type UpgradeResult =
  { upgraded: true; folder: string } | { upgraded: false; folder: string; problems: string[] };

// What SQLite's own checks find wrong in a file, in plain words; none when both pass
function checkFile(client: Database.Database): string[] {
  const brokenLinks = client.pragma("foreign_key_check") as { table: string; parent: string }[];
  const integrity = client.pragma("integrity_check", { simple: true });
  return [
    ...brokenLinks.map(
      (row) => `${client.name}: a ${row.table} row points at a missing ${row.parent} row`,
    ),
    ...(integrity === "ok" ? [] : [`${client.name}: integrity check says ${String(integrity)}`]),
  ];
}

// Drizzle reports a failed migration as "Failed to run the query ..." with SQLite's own reason,
// such as "no such table", as its cause, so the release lead sees both
function messageOf(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message;
}

/**
 * Upgrades the data in files to this release. On success the after snapshot joins the copy's
 * record; on failure the copy is back in place and problems says why.
 */
export function upgrade(
  files: DataFiles,
  migrations: MigrationFolders,
  intendedChanges: readonly IntendedChange[],
): UpgradeResult {
  const newest = listCopies(files.updateCopiesDir).at(-1);
  // A copy already used by a passed upgrade is from before the last update, not this one
  if (newest === undefined || newest.record.after !== undefined) {
    throw new Error(
      "No new pre-update copy. Stop the services and take one from the release that is running now",
    );
  }
  const { folder, record } = newest;

  const gym = openDatabase(files.gymDbFile);
  const localOnly = openDatabase(files.localOnlyDbFile);
  let problems: string[];
  let after: Snapshot | undefined;
  try {
    refuseNewerSchema(gym, migrations.gym);
    refuseNewerSchema(localOnly, migrations.localOnly);
    migrate(drizzle({ client: gym }), { migrationsFolder: migrations.gym });
    migrate(drizzle({ client: localOnly }), { migrationsFolder: migrations.localOnly });
    problems = [...checkFile(gym), ...checkFile(localOnly)];
    if (problems.length === 0) {
      after = snapshot(drizzle({ client: gym }), record.manilaDate);
      problems = unexpectedDifferences(record.before, after, intendedChanges).map(
        (difference) =>
          `${difference.key} was ${String(difference.before)}, now ${String(difference.after)}, and the release doesn't list that change`,
      );
    }
  } catch (error) {
    // A failed migration has already rolled itself back; the copy goes back anyway, in case the
    // other file had already moved on
    problems = [messageOf(error)];
  } finally {
    gym.close();
    localOnly.close();
  }

  if (problems.length > 0 || after === undefined) {
    restoreCopy(files, folder);
    return { upgraded: false, folder, problems };
  }
  writeCopyRecord(folder, { ...record, after });
  return { upgraded: true, folder };
}
