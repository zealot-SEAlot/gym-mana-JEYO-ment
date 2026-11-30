// Member edits, consent changes, and code replacement (R8, R9, R59, U8) against a real test
// database. Who may call each route is the permission matrix's job; the rules are tested here.
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONSENT_TEXT, editMemberSchema, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { scanAtDoor } from "../checkins/checkin.service.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { changeConsents, editMember, replaceCode, replaceEveryCode } from "./member-edits.ts";
import { findMember, registerMember } from "./members.service.ts";
import { memberPhotoPath, saveMemberPhoto } from "./photos.ts";

const NOW = new Date("2026-11-24T02:00:00.000Z");
const OWNER = { accountId: 1, displayName: "Jeyo", role: "owner" as const };
const LEE = { accountId: 2, displayName: "Lee", role: "staff" as const };

describe("member edits", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let photosDir: string;

  beforeEach(() => {
    ({ sqlite, db: gym, localOnlyDb: localOnly } = openTestDatabase());
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    photosDir = join(mkdtempSync(join(tmpdir(), "jeyos-member-edits-test-")), "photos");
  });

  afterEach(() => {
    sqlite.close();
    if (localOnly.$client.open) {
      localOnly.$client.close();
    }
    rmSync(join(photosDir, ".."), { recursive: true, force: true });
  });

  // Ana, active through the end of the year so her card opens the door
  function register(name = "Ana Cruz", onlineBackup = true) {
    const form = registerMemberSchema.parse({
      name,
      phone: "0917 123 4567",
      email: "ana@example.com",
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup,
      reminders: false,
    });
    const member = registerMember(gym, localOnly, form, OWNER, NOW);
    carryOverExpiry(gym, member.id, "2026-12-31", OWNER, NOW);
    return member;
  }

  const edit = (id: number, form: object, by: typeof OWNER | typeof LEE = LEE) =>
    editMember(gym, localOnly, id, editMemberSchema.parse(form), by, NOW);

  const personalValues = () =>
    sqlite
      .prepare(
        "SELECT a.action, a.table_name, a.account_name, p.member_id, p.field, p.before, p.after FROM audit_personal_values p JOIN audit_log a ON a.id = p.audit_log_id ORDER BY p.id",
      )
      .all();

  it("saves a staff phone change, and the personal-values table holds the old and new numbers", () => {
    const { id } = register();

    expect(edit(id, { phone: "0918 765 4321", email: "ana@example.com" })).toBe("saved");

    expect(findMember(gym, localOnly, id)?.phone).toBe("09187654321");
    // The unchanged email got no row
    expect(personalValues()).toEqual([
      {
        action: "member_edit",
        table_name: "member_details",
        account_name: "Lee",
        member_id: id,
        field: "phone",
        before: "09171234567",
        after: "09187654321",
      },
    ]);
    // The rest of the audit row holds no personal value (R41)
    expect(
      sqlite
        .prepare("SELECT before_json, after_json FROM audit_log WHERE action = 'member_edit'")
        .get(),
    ).toEqual({ before_json: null, after_json: null });
  });

  it("refuses a staff name change, and saves and logs an owner name change", () => {
    const { id } = register();

    expect(edit(id, { name: "Ana C. Santos", phone: "0918 765 4321" })).toBe("name_needs_owner");
    // Nothing from that form was saved, not even the phone
    expect(findMember(gym, localOnly, id)).toMatchObject({
      name: "Ana Cruz",
      phone: "09171234567",
    });
    // Staff sending the name unchanged is no name change
    expect(edit(id, { name: "Ana Cruz" })).toBe("saved");

    expect(edit(id, { name: "Ana C. Santos" }, OWNER)).toBe("saved");

    expect(findMember(gym, localOnly, id)?.name).toBe("Ana C. Santos");
    expect(personalValues()).toEqual([
      expect.objectContaining({
        account_name: "Jeyo",
        field: "name",
        before: "Ana Cruz",
        after: "Ana C. Santos",
      }),
    ]);
  });

  // Every text value in the gym file that contains one of the values: the file Litestream copies
  function inGymFile(values: string[]) {
    const tables = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .pluck()
      .all() as string[];
    return tables.flatMap((table) =>
      (
        sqlite.prepare("SELECT name FROM pragma_table_info(?)").pluck().all(table) as string[]
      ).flatMap((column) =>
        values.filter(
          (value) =>
            sqlite
              .prepare(`SELECT 1 FROM "${table}" WHERE instr("${column}", ?) > 0`)
              .get(value) !== undefined,
        ),
      ),
    );
  }

  const localValues = () =>
    localOnly.$client
      .prepare(
        "SELECT audit_log_id, member_id, field, before, after, redacted FROM audit_personal_values ORDER BY id",
      )
      .all();

  it("logs a local-only member's old and new values in the local-only file, never the gym file (KTD13)", () => {
    const { id } = register("Ben Reyes", false);

    expect(edit(id, { phone: "0918 765 4321", email: "" })).toBe("saved");

    expect(localOnly.$client.prepare("SELECT phone, email FROM member_details").get()).toEqual({
      phone: "09187654321",
      email: null,
    });
    const auditLogId = sqlite
      .prepare("SELECT id FROM audit_log WHERE action = 'member_edit'")
      .pluck()
      .get();
    // Who and when stay in the gym's audit log; the values don't
    expect(personalValues()).toEqual([]);
    expect(localValues()).toEqual([
      {
        audit_log_id: auditLogId,
        member_id: id,
        field: "phone",
        before: "09171234567",
        after: "09187654321",
        redacted: 0,
      },
      {
        audit_log_id: auditLogId,
        member_id: id,
        field: "email",
        before: "ana@example.com",
        after: null,
        redacted: 0,
      },
    ]);
    expect(inGymFile(["Ben Reyes", "09171234567", "09187654321", "ana@example.com"])).toEqual([]);
    expect(edit(999, { phone: "0918 765 4321" })).toBe("member_not_found");
  });

  it("takes a member's logged values out of the gym file when they withdraw the online backup", () => {
    const { id } = register();
    edit(id, { phone: "0918 765 4321" });
    saveMemberPhoto(gym, localOnly, photosDir, id, Buffer.from("a face"), LEE, NOW);
    const [photo] = readdirSync(join(photosDir, "online-backup"));

    changeConsents(
      gym,
      localOnly,
      photosDir,
      id,
      { consentTextVersion: CONSENT_TEXT.version, onlineBackup: false, reminders: false },
      LEE,
      NOW,
    );

    expect(
      inGymFile(["Ana Cruz", "09171234567", "09187654321", "ana@example.com", photo!]),
    ).toEqual([]);
    // Blanked and marked in the gym file, kept whole in the local-only file
    expect(
      sqlite.prepare("SELECT DISTINCT before, after, redacted FROM audit_personal_values").all(),
    ).toEqual([{ before: null, after: null, redacted: 1 }]);
    expect(localValues()).toEqual([
      expect.objectContaining({ field: "phone", before: "09171234567", after: "09187654321" }),
      expect.objectContaining({ field: "photo", before: null, after: photo }),
    ]);

    // Back to the online backup: the old values stay private, and a new edit logs in the gym file
    changeConsents(
      gym,
      localOnly,
      photosDir,
      id,
      { consentTextVersion: CONSENT_TEXT.version, onlineBackup: true, reminders: false },
      LEE,
      NOW,
    );
    edit(id, { email: "ana.cruz@example.com" });

    expect(localValues()).toHaveLength(2);
    expect(personalValues()).toEqual([
      expect.objectContaining({ field: "phone", before: null, after: null }),
      expect.objectContaining({ field: "photo", before: null, after: null }),
      expect.objectContaining({
        field: "email",
        before: "ana@example.com",
        after: "ana.cruz@example.com",
      }),
    ]);
  });

  describe("consent changes (R8, KTD13)", () => {
    const answers = (onlineBackup: boolean, reminders = false) => ({
      consentTextVersion: CONSENT_TEXT.version,
      onlineBackup,
      reminders,
    });
    const change = (id: number, onlineBackup: boolean, reminders = false) =>
      changeConsents(gym, localOnly, photosDir, id, answers(onlineBackup, reminders), LEE, NOW);
    const namesIn = (file: GymDatabase) =>
      file.$client.prepare("SELECT name FROM member_details").all();
    const folder = (name: string) =>
      existsSync(join(photosDir, name)) ? readdirSync(join(photosDir, name)) : [];

    it("moves the details and photo to the local-only file and folder, and back again", () => {
      const { id } = register();
      saveMemberPhoto(gym, localOnly, photosDir, id, Buffer.from("a face"), LEE, NOW);
      const [photo] = folder("online-backup");

      expect(change(id, false)).toBe("saved");

      expect(namesIn(gym)).toEqual([]);
      expect(namesIn(localOnly)).toEqual([{ name: "Ana Cruz" }]);
      expect(folder("online-backup")).toEqual([]);
      expect(folder("local-only")).toEqual([photo]);
      expect(memberPhotoPath(gym, localOnly, photosDir, id)).toBe(
        join(photosDir, "local-only", photo!),
      );
      expect(findMember(gym, localOnly, id)).toMatchObject({ onlineBackup: false, hasPhoto: true });

      expect(change(id, true, true)).toBe("saved");

      expect(namesIn(gym)).toEqual([{ name: "Ana Cruz" }]);
      expect(namesIn(localOnly)).toEqual([]);
      expect(folder("online-backup")).toEqual([photo]);
      expect(folder("local-only")).toEqual([]);
      expect(findMember(gym, localOnly, id)).toMatchObject({ onlineBackup: true, reminders: true });
      // Each change of mind is its own row, naming who recorded it (R8)
      expect(
        sqlite.prepare("SELECT online_backup, reminders, entered_by_name FROM consents").all(),
      ).toEqual([
        { online_backup: 1, reminders: 0, entered_by_name: "Jeyo" },
        { online_backup: 0, reminders: 0, entered_by_name: "Lee" },
        { online_backup: 1, reminders: 1, entered_by_name: "Lee" },
      ]);
    });

    it("moves nothing when only the reminders answer changes, or the photo file is lost", () => {
      const { id } = register();
      expect(change(id, true, true)).toBe("saved");
      expect(namesIn(gym)).toEqual([{ name: "Ana Cruz" }]);

      // The row names a photo, but a power cut lost the file
      gym.$client.exec("UPDATE member_details SET photo_file_name = '1-lost.jpg'");
      expect(change(id, false)).toBe("saved");
      expect(namesIn(localOnly)).toEqual([{ name: "Ana Cruz" }]);
      expect(change(999, false)).toBe("member_not_found");
    });

    it("keeps the details in the gym file when the move to the local-only file fails", () => {
      const { id } = register();
      localOnly.$client.close();

      expect(() => change(id, false)).toThrow("The database connection is not open");

      expect(namesIn(gym)).toEqual([{ name: "Ana Cruz" }]);
      expect(sqlite.prepare("SELECT count(*) AS n FROM consents").get()).toEqual({ n: 1 });
    });

    it("overwrites a copy an interrupted move left in the local-only file", () => {
      const { id } = register();
      localOnly.$client
        .prepare("INSERT INTO member_details (member_id, name) VALUES (?, 'Leftover')")
        .run(id);

      change(id, false);

      expect(namesIn(localOnly)).toEqual([{ name: "Ana Cruz" }]);
    });
  });

  describe("code replacement (R9)", () => {
    const scan = (code: string) =>
      scanAtDoor(gym, localOnly, photosDir, { deviceId, scannedValue: code, address: null }, NOW);
    let deviceId: number;

    beforeEach(() => {
      deviceId = Number(
        sqlite
          .prepare(
            "INSERT INTO devices (token_hash, csrf_token, paired_at) VALUES (?, 'csrf', '2026-09-01T00:00:00.000Z')",
          )
          .run("a".repeat(64)).lastInsertRowid,
      );
    });

    it("gives the member a new code, and the old one scans as invalid", async () => {
      const { id, code: oldCode } = register();

      expect(replaceCode(gym, id, LEE, NOW)).toBe(true);

      const newCode = findMember(gym, localOnly, id)!.code;
      expect(newCode).toMatch(/^[0-9A-F]{32}$/);
      expect(newCode).not.toBe(oldCode);
      expect((await scan(oldCode)).result.reason).toBe("invalid_code");
      expect((await scan(newCode)).result.accepted).toBe(true);
      // Logged without either code: the old one is useless, the new one a secret (R53)
      expect(
        sqlite
          .prepare(
            "SELECT table_name, row_id, action, account_name, after_json FROM audit_log WHERE table_name = 'members'",
          )
          .all(),
      ).toEqual([
        {
          table_name: "members",
          row_id: id,
          action: "member_edit",
          account_name: "Lee",
          after_json: '{"code":"replaced"}',
        },
      ]);
      expect(replaceCode(gym, 999, LEE, NOW)).toBe(false);
    });

    it("replaces every member's code at once, and every old code is refused at the door", async () => {
      const members = [register("Ana Cruz"), register("Ben Reyes", false), register("Carla Diaz")];

      expect(replaceEveryCode(gym, OWNER, NOW)).toBe(3);

      for (const { id, code } of members) {
        expect(findMember(gym, localOnly, id)!.code).not.toBe(code);
        expect((await scan(code)).result.reason).toBe("invalid_code");
      }
      expect(
        sqlite
          .prepare("SELECT count(*) AS n FROM audit_log WHERE reason = ?")
          .get("Every member's code replaced"),
      ).toEqual({ n: 3 });
    });
  });
});
