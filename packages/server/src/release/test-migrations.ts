// Copies of this release's migrations folders for the release tests, changed to stand for another
// release: the folder as the previous release had it (its newest migration left out), or with one
// more migration a next release might bring. Tests only; the server never imports this.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { GYM_MIGRATIONS, LOCAL_ONLY_MIGRATIONS } from "../db/client.ts";
import type { GymDatabase } from "../db/client.ts";
import type { MigrationFolders } from "./pre-update-copy.ts";

interface Journal {
  entries: { idx: number; when: number; tag: string }[];
}

function changedCopy(from: string, to: string, change: { addSql?: string }): string {
  cpSync(from, to, { recursive: true });
  const journalFile = join(to, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalFile, "utf8")) as Journal;
  const newest = journal.entries.pop();
  if (newest === undefined) {
    throw new Error(`${from} has no migrations`);
  }
  if (change.addSql !== undefined) {
    // Put the newest back, then one more after it, the way drizzle-kit adds a migration
    const tag = "9999_next_release";
    journal.entries.push(newest, { ...newest, idx: newest.idx + 1, when: newest.when + 1, tag });
    writeFileSync(join(to, `${tag}.sql`), change.addSql);
  }
  writeFileSync(journalFile, JSON.stringify(journal));
  return to;
}

/** Both folders without their newest migration, as the previous release had them. */
export function previousRelease(root: string): MigrationFolders {
  return {
    gym: changedCopy(GYM_MIGRATIONS, join(root, "previous-gym"), {}),
    localOnly: changedCopy(LOCAL_ONLY_MIGRATIONS, join(root, "previous-local-only"), {}),
  };
}

/**
 * Takes a gym file filled by this release back to the previous release's tables, rows kept, so an
 * upgrade test runs the newest migration over real rows. This release's code can't fill a file
 * that lacks the newest columns, because Drizzle names every column when it inserts.
 * A new gym migration must replace both the name and the SQL here with its own.
 */
export function undoNewestGymMigration(gym: GymDatabase): void {
  const journal = JSON.parse(
    readFileSync(join(GYM_MIGRATIONS, "meta", "_journal.json"), "utf8"),
  ) as Journal;
  const newest = journal.entries.at(-1)?.tag;
  if (newest !== "0007_receipt_photos") {
    throw new Error(`undoNewestGymMigration must undo ${String(newest)}: write its SQL here`);
  }
  gym.$client.exec(`
    ALTER TABLE payments DROP COLUMN receipt_file_name;
    DELETE FROM __drizzle_migrations
      WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations);
  `);
}

/** This release's folders plus one more gym migration, made of the statements in sql. */
export function nextRelease(root: string, sql: string): MigrationFolders {
  return {
    gym: changedCopy(GYM_MIGRATIONS, join(root, "next-gym"), { addSql: sql }),
    localOnly: LOCAL_ONLY_MIGRATIONS,
  };
}

/** This release's own folders. */
export const THIS_RELEASE_MIGRATIONS: MigrationFolders = {
  gym: GYM_MIGRATIONS,
  localOnly: LOCAL_ONLY_MIGRATIONS,
};
