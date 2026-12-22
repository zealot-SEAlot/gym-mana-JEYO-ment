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

    describe("approval requests (U24)", () => {
      let db: Database.Database;

      beforeEach(() => {
        db = migrated("gym.db", GYM_MIGRATIONS);
        addStaffAccount(db, "Lee");
        db.exec(
          `INSERT INTO devices (id, token_hash, csrf_token, paired_at) VALUES (1, '${"a".repeat(64)}', 'csrf', '2026-12-21T02:00:00.000Z')`,
        );
        addPayment(db, "PAID 1");
        db.exec(
          `INSERT INTO day_passes (id, occurred_at, entered_at, manila_date, entry_mode, entered_by_account_id, entered_by_name, token, payment_id)
           VALUES (1, '2026-12-21T02:00:00.000Z', '2026-12-21T02:00:00.000Z', '2026-12-21', 'normal', 1, 'Lee', 'TOKEN', 1)`,
        );
      });

      // A waiting request, with any columns changed
      function addRequest(changes: Record<string, string | number | null> = {}) {
        const row = {
          kind: "day_pass",
          status: "waiting",
          method: "gcash",
          reference_number: "AB 12",
          receipt_file_name: "receipt.jpg",
          device_id: 1,
          requested_at: "2026-12-21T10:00:00.000Z",
          ...changes,
        };
        const names = Object.keys(row);
        db.prepare(
          `INSERT INTO approval_requests (${names.join(", ")}) VALUES (${names.map((name) => `@${name}`).join(", ")})`,
        ).run(row);
      }
      const DECIDED = {
        decided_by_account_id: 1,
        decided_by_name: "Lee",
        decided_at: "2026-12-21T10:02:00.000Z",
      };

      it("lets a reference wait once, ignoring spaces and case, and again after an answer", () => {
        addRequest();
        expect(() => addRequest({ reference_number: "ab12" })).toThrow(
          "UNIQUE constraint failed: approval_requests.reference_number_key",
        );

        db.exec("UPDATE approval_requests SET status = 'expired'");
        expect(() => addRequest({ reference_number: "ab12" })).not.toThrow();
      });

      it.each([
        ["an approval with its pass", { status: "approved", day_pass_id: 1, ...DECIDED }],
        ["a rejection with a reason", { status: "rejected", rejection_reason: "No", ...DECIDED }],
        ["an expiry without its photo", { status: "expired", receipt_file_name: null }],
      ])("takes %s", (_name, changes) => {
        expect(() => addRequest(changes)).not.toThrow();
      });

      it.each([
        ["cash", { method: "cash" }, "method"],
        ["a blank reference", { reference_number: "  " }, "reference"],
        ["a waiting request without a photo", { receipt_file_name: null }, "receipt_while_waiting"],
        ["an unknown status", { status: "lost" }, "answer_matches_status"],
        ["an approval without a pass", { status: "approved", ...DECIDED }, "answer_matches_status"],
        [
          "an approval nobody made",
          { status: "approved", day_pass_id: 1 },
          "answer_matches_status",
        ],
        [
          "a rejection without a reason",
          { status: "rejected", rejection_reason: " ", ...DECIDED },
          "answer_matches_status",
        ],
        ["a waiting request with an answer", DECIDED, "answer_matches_status"],
      ])("refuses %s", (_name, changes, rule) => {
        expect(() => addRequest(changes)).toThrow(
          `CHECK constraint failed: approval_requests_${rule}`,
        );
      });

      it("keeps the request but forgets the tablet when the owner revokes it", () => {
        addRequest();
        db.exec("DELETE FROM devices");

        expect(db.prepare("SELECT status, device_id FROM approval_requests").all()).toEqual([
          { status: "waiting", device_id: null },
        ]);
      });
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
