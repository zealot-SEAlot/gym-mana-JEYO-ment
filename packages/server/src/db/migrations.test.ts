// Runs both migrations on real database files, so a rule that drizzle-kit writes wrongly fails
// here instead of on the gym PC. The domain tests only list each rule's name (schema session, block 8)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import * as schema from "@jeyos/domain";
import type Database from "better-sqlite3";
import { is } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { previousRelease } from "../release/test-migrations.ts";
import { openDatabase } from "./client.ts";

const GYM_MIGRATIONS = fileURLToPath(new URL("./migrations/gym", import.meta.url));
const LOCAL_ONLY_MIGRATIONS = fileURLToPath(new URL("./migrations/local-only", import.meta.url));

// Every table the domain package defines for the gym database, read from its exports. The
// local-only file's audit table shares a name with the gym's, and lives only in that file (U8)
const tables = Object.values(schema)
  .filter((value) => value !== schema.localAuditPersonalValues)
  .filter((value) => is(value, SQLiteTable))
  .map((table) => getTableConfig(table));

// Every trigger the hand-written migrations create, less any a later one drops on purpose.
// drizzle-kit rebuilds a table it can't ALTER by copying it to __new_<table>, dropping the old
// one, and renaming, and dropping a table deletes its triggers without a word (U20). A rebuild
// that forgets to write them again fails here
function triggersWritten(migrationsFolder: string): string[] {
  const names = new Set<string>();
  for (const migration of readMigrationFiles({ migrationsFolder })) {
    for (const statement of migration.sql) {
      const created = /CREATE TRIGGER (\w+)/.exec(statement)?.[1];
      const dropped = /DROP TRIGGER (?:IF EXISTS )?(\w+)/.exec(statement)?.[1];
      if (created !== undefined) {
        names.add(created);
      }
      if (dropped !== undefined) {
        names.delete(dropped);
      }
    }
  }
  return [...names].sort();
}

describe("migrations", () => {
  let folder: string;
  let connections: Database.Database[];

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-migrations-test-"));
    connections = [];
  });

  afterEach(() => {
    // Windows cannot delete a database file that is still open
    for (const connection of connections) {
      connection.close();
    }
    rmSync(folder, { recursive: true, force: true });
  });

  function migrated(fileName: string, migrationsFolder: string): Database.Database {
    const db = openDatabase(join(folder, fileName));
    connections.push(db);
    migrate(drizzle({ client: db }), { migrationsFolder });
    return db;
  }

  // Tables, indexes, or triggers in the file, leaving out SQLite's own and drizzle's migration record
  function namesOf(db: Database.Database, type: "table" | "index" | "trigger"): string[] {
    return db
      .prepare<[string], { name: string }>(
        "SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name",
      )
      .all(type)
      .map((row) => row.name);
  }

  function addStaffAccount(db: Database.Database, signInName: string) {
    db.prepare(
      "INSERT INTO accounts (display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (?, ?, 'staff', 'hash', 'argon2id')",
    ).run(signInName, signInName);
  }

  function addPayment(db: Database.Database, referenceNumber: string, voided = false) {
    db.prepare(
      `INSERT INTO payments (occurred_at, entered_at, manila_date, entry_mode, voided,
         entered_by_account_id, entered_by_name, kind, amount_centavos, method, reference_number)
       VALUES ('2026-11-23T02:00:00.000Z', '2026-11-23T02:00:00.000Z', '2026-11-23', 'normal', ?,
         1, 'Lee', 'sale', 8000, 'gcash', ?)`,
    ).run(voided ? 1 : 0, referenceNumber);
  }

  describe("gym database", () => {
    it("creates every table and index the domain package defines, and nothing else", () => {
      const db = migrated("gym.db", GYM_MIGRATIONS);

      expect(namesOf(db, "table")).toEqual(tables.map((table) => table.name).sort());
      // Named unique indexes, plus the ones drizzle-kit names after a .unique() column
      const indexes = tables.flatMap((table) => [
        ...table.indexes.map((index) => index.config.name),
        ...table.columns.filter((column) => column.isUnique).map((column) => column.uniqueName),
      ]);
      expect(namesOf(db, "index")).toEqual(indexes.sort());
    });

    it("keeps every trigger the migrations wrote, after all of them run", () => {
      const db = migrated("gym.db", GYM_MIGRATIONS);

      expect(namesOf(db, "trigger")).toEqual(triggersWritten(GYM_MIGRATIONS));
    });

    it("holds the one system state row, and refuses a second", () => {
      const db = migrated("gym.db", GYM_MIGRATIONS);

      expect(db.prepare("SELECT id FROM system_state").all()).toEqual([{ id: 1 }]);
      expect(() => db.exec("INSERT INTO system_state (id) VALUES (2)")).toThrow(
        "CHECK constraint failed: system_state_one_row",
      );
    });

    it("refuses a sign-in name that differs from another only in upper and lower case", () => {
      const db = migrated("gym.db", GYM_MIGRATIONS);
      addStaffAccount(db, "Lee");

      expect(() => addStaffAccount(db, "lee")).toThrow("UNIQUE constraint failed");
    });

    it("keeps one recovery code at a time, and refuses a code stored as anything but its hash", () => {
      const db = migrated("gym.db", GYM_MIGRATIONS);
      const addRecoveryCode = (codeHash: string) =>
        db
          .prepare(
            "INSERT INTO one_time_codes (purpose, code_hash, created_at, expires_at) VALUES ('recovery', ?, '2026-11-23T02:00:00.000Z', '2027-11-23T02:00:00.000Z')",
          )
          .run(codeHash);

      addRecoveryCode("a".repeat(64));
      expect(() => addRecoveryCode("b".repeat(64))).toThrow(
        "UNIQUE constraint failed: one_time_codes.purpose",
      );
      db.exec("DELETE FROM one_time_codes");
      // A plain 12-character code typed in by mistake, instead of its 64-character SHA-256
      expect(() => addRecoveryCode("ABCD-EFGH-JK")).toThrow(
        "CHECK constraint failed: one_time_codes_code_hash",
      );
    });

    it("refuses an e-wallet reference already on file, ignoring spaces and case, unless voided", () => {
      const db = migrated("gym.db", GYM_MIGRATIONS);
      addStaffAccount(db, "Lee");
      addPayment(db, "AB 12");

      expect(() => addPayment(db, "ab12")).toThrow(
        "UNIQUE constraint failed: payments.reference_number_key",
      );
      // Staff void the mistyped payment and enter the same transfer again (block 4)
      addPayment(db, "ab12", true);
      db.exec("UPDATE payments SET voided = 1 WHERE reference_number = 'AB 12'");
      expect(() => addPayment(db, "ab12")).not.toThrow();
    });

    it("keeps the codes on file when U18 rebuilds one_time_codes, and ties member codes to a member", () => {
      // The gym PC as the previous release left it, with the owner's recovery code on file
      const db = migrated("gym.db", previousRelease(folder).gym);
      db.exec(
        `INSERT INTO one_time_codes (purpose, code_hash, created_at, expires_at) VALUES ('recovery', '${"a".repeat(64)}', '2026-11-23T02:00:00.000Z', '2027-11-23T02:00:00.000Z')`,
      );
      migrate(drizzle({ client: db }), { migrationsFolder: GYM_MIGRATIONS });

      expect(db.prepare("SELECT purpose, member_id FROM one_time_codes").all()).toEqual([
        { purpose: "recovery", member_id: null },
      ]);
      // A member access code must name its member, and no other code may
      expect(() =>
        db.exec(
          `INSERT INTO one_time_codes (purpose, code_hash, created_at, expires_at) VALUES ('member_access', '${"b".repeat(64)}', '2026-11-23T02:00:00.000Z', '2026-11-23T02:30:00.000Z')`,
        ),
      ).toThrow("CHECK constraint failed: one_time_codes_member_access");
    });
  });

  describe("local-only file", () => {
    it("keeps every trigger the migrations wrote, after all of them run", () => {
      const db = migrated("local-only.db", LOCAL_ONLY_MIGRATIONS);

      expect(namesOf(db, "trigger")).toEqual(triggersWritten(LOCAL_ONLY_MIGRATIONS));
    });

    it("holds only member details and their audit values, so no other gym data stays off the online backup", () => {
      const db = migrated("local-only.db", LOCAL_ONLY_MIGRATIONS);

      expect(namesOf(db, "table")).toEqual(["audit_personal_values", "member_details"]);
    });

    it("keeps its audit values append-only, like the gym's: no delete, no change but a redaction (KTD9)", () => {
      const db = migrated("local-only.db", LOCAL_ONLY_MIGRATIONS);
      db.exec(
        "INSERT INTO audit_personal_values (audit_log_id, member_id, field, before, after) VALUES (1, 1, 'phone', '09171234567', '09187654321')",
      );

      expect(() => db.exec("DELETE FROM audit_personal_values")).toThrow(
        "audit_personal_values rows cannot be deleted",
      );
      // Outside an erasure, even a redaction is refused
      expect(() =>
        db.exec("UPDATE audit_personal_values SET before = NULL, after = NULL, redacted = 1"),
      ).toThrow("audit_personal_values rows can only be redacted by an erasure");
    });

    it("gives member_details the same columns as the schema, so details move between files unchanged", () => {
      const db = migrated("local-only.db", LOCAL_ONLY_MIGRATIONS);
      const columns = db
        .prepare<[], { name: string; type: string; notnull: number }>(
          "SELECT name, type, \"notnull\" FROM pragma_table_info('member_details') ORDER BY cid",
        )
        .all()
        // SQLite reports types in upper case (INTEGER) and notnull as 0 or 1; Drizzle uses integer and true/false
        .map((column) => ({
          ...column,
          type: column.type.toLowerCase(),
          notnull: column.notnull === 1,
        }));

      expect(columns).toEqual(
        getTableConfig(schema.memberDetails).columns.map((column) => ({
          name: column.name,
          type: column.getSQLType(),
          notnull: column.notNull,
        })),
      );
    });
  });
});
