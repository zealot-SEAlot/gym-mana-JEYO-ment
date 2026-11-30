import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { GYM_MIGRATIONS, openDatabase, openGymDatabase } from "../db/client.ts";
import {
  databaseSchemaVersion,
  refuseToStartOnOtherSchema,
  releaseSchemaVersion,
} from "./schema-version.ts";
import { previousRelease } from "./test-migrations.ts";

describe("schema version (KTD17)", () => {
  let folder: string;
  let gymFile: string;
  let connections: Database.Database[];

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-schema-version-test-"));
    gymFile = join(folder, "gym.db");
    connections = [];
  });

  afterEach(() => {
    // Windows cannot delete a database file that is still open
    for (const connection of connections) {
      connection.close();
    }
    rmSync(folder, { recursive: true, force: true });
  });

  // A gym database file built by the migrations in migrationsFolder, then closed
  function builtBy(migrationsFolder: string): void {
    const db = openDatabase(gymFile);
    migrate(drizzle({ client: db }), { migrationsFolder });
    db.close();
  }

  function versionOfFile(): number {
    const db = openDatabase(gymFile);
    connections.push(db);
    return databaseSchemaVersion(db);
  }

  it("sets up a brand-new file at this release's version, and opens it again after a restart", () => {
    connections.push(openGymDatabase(gymFile).$client);
    const again = openGymDatabase(gymFile).$client;
    connections.push(again);

    expect(databaseSchemaVersion(again)).toBe(releaseSchemaVersion(GYM_MIGRATIONS));
    expect(releaseSchemaVersion(GYM_MIGRATIONS)).toBeGreaterThan(0);
  });

  it("an older release refuses to start on a database a newer release upgraded", () => {
    builtBy(GYM_MIGRATIONS);
    // The previous release's server, opening the file this release made
    const previous = previousRelease(folder);
    const db = openDatabase(gymFile);
    connections.push(db);

    expect(() => {
      migrateOrRefuse(db, previous.gym);
    }).toThrow("newer than this release's");
    // It changed nothing
    expect(versionOfFile()).toBe(releaseSchemaVersion(GYM_MIGRATIONS));
  });

  it("this release refuses to start on a database a later release upgraded", () => {
    builtBy(GYM_MIGRATIONS);
    const db = openDatabase(gymFile);
    db.exec("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('later', 9999999999999)");
    db.close();

    expect(() => openGymDatabase(gymFile)).toThrow("A newer release upgraded it");
  });

  it("refuses to start on an older release's database, leaving the upgrade to the upgrade command", () => {
    const previous = previousRelease(folder);
    builtBy(previous.gym);

    expect(() => openGymDatabase(gymFile)).toThrow("Run the upgrade");
    expect(versionOfFile()).toBe(releaseSchemaVersion(previous.gym));
  });
});

// What openGymDatabase does, with another release's migrations folder
function migrateOrRefuse(db: Database.Database, migrationsFolder: string): void {
  refuseToStartOnOtherSchema(db, migrationsFolder);
  migrate(drizzle({ client: db }), { migrationsFolder });
}
