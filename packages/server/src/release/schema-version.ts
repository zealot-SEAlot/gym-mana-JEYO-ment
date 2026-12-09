// The schema version (KTD17, U20 step 1): how many migrations a database file has had. Drizzle
// records each migration it runs in the file's own __drizzle_migrations table, so the version is
// stored in the database itself. From go-live, migrations are only ever added, never changed or
// removed, so the count says which release's tables a file has. Each file has its own count.
import type Database from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";

/** How many migrations this database file has had: 0 for a brand-new file. */
export function databaseSchemaVersion(client: Database.Database): number {
  const hasTable = client
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();
  if (hasTable === undefined) {
    return 0;
  }
  return client.prepare<[], number>("SELECT count(*) FROM __drizzle_migrations").pluck().get() ?? 0;
}

/** How many migrations this release carries in migrationsFolder. */
export function releaseSchemaVersion(migrationsFolder: string): number {
  return readMigrationFiles({ migrationsFolder }).length;
}

/**
 * Refuses a database a newer release has already upgraded, because this release's code doesn't
 * know its tables (KTD17). Returns both versions, so the caller can check more.
 */
export function refuseNewerSchema(
  client: Database.Database,
  migrationsFolder: string,
): { database: number; release: number } {
  const database = databaseSchemaVersion(client);
  const release = releaseSchemaVersion(migrationsFolder);
  if (database > release) {
    throw new Error(
      `${client.name} has schema version ${database}, newer than this release's ${release}. ` +
        "A newer release upgraded it: start that release, or roll back with ops/UPDATE-AND-ROLLBACK.md",
    );
  }
  return { database, release };
}

/**
 * The check when the server starts. A brand-new file may be set up from scratch, and a file at
 * this release's version opens as it is. A file an older release made is refused: only the
 * upgrade command migrates it, after the pre-update copy (ops/UPDATE-AND-ROLLBACK.md)
 */
export function refuseToStartOnOtherSchema(
  client: Database.Database,
  migrationsFolder: string,
): void {
  const { database, release } = refuseNewerSchema(client, migrationsFolder);
  if (database > 0 && database < release) {
    throw new Error(
      `${client.name} has schema version ${database}, older than this release's ${release}. ` +
        "Run the upgrade in ops/UPDATE-AND-ROLLBACK.md before starting this release",
    );
  }
}
