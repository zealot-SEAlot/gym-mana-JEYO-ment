// The owner's erasure of a former member (R62, KTD9, U8) against real test databases and a real
// photos folder. That staff can't call it is checked in members.routes.test.ts and the matrix.
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { membershipSection } from "@jeyos/domain";
import { CONSENT_TEXT, editMemberSchema, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkInAtDesk, scanAtDoor } from "../checkins/checkin.service.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { renewMember } from "../membership/ledger.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { paymentsOn } from "../payments/payments.service.ts";
import { addPlan } from "../plans/plans.service.ts";
import type { Plan } from "../plans/plans.service.ts";
import { eraseMember } from "./erasure.ts";
import { changeConsents, editMember } from "./member-edits.ts";
import { findMember, listMembers, registerMember, searchMembers } from "./members.service.ts";
import { saveMemberPhoto } from "./photos.ts";

const at = (manilaDay: string, hour = 10) =>
  new Date(`${manilaDay}T${String(hour).padStart(2, "0")}:00:00+08:00`);
const OWNER = { accountId: 1, displayName: "Jeyo", role: "owner" as const };
const LEE = { accountId: 2, displayName: "Lee", role: "staff" as const };

describe("eraseMember", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let photosDir: string;
  let deviceId: number;
  let monthly: Plan;

  beforeEach(() => {
    ({ sqlite, db: gym, localOnlyDb: localOnly } = openTestDatabase());
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    deviceId = Number(
      sqlite
        .prepare(
          "INSERT INTO devices (token_hash, csrf_token, paired_at) VALUES (?, 'csrf', '2026-09-01T00:00:00.000Z')",
        )
        .run("a".repeat(64)).lastInsertRowid,
    );
    photosDir = join(mkdtempSync(join(tmpdir(), "jeyos-erasure-test-")), "photos");
    monthly = addPlan(gym, {
      name: "Monthly",
      price: "800",
      length: 1,
      lengthUnit: "month",
    }) as Plan;
  });

  afterEach(() => {
    sqlite.close();
    if (localOnly.$client.open) {
      localOnly.$client.close();
    }
    rmSync(join(photosDir, ".."), { recursive: true, force: true });
  });

  function register(name: string, onlineBackup = true, phone = "0917 123 4567") {
    const form = registerMemberSchema.parse({
      name,
      phone,
      email: `${name.split(" ")[0]!.toLowerCase()}@example.com`,
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup,
      reminders: false,
    });
    return registerMember(gym, localOnly, form, OWNER, at("2026-09-01", 9));
  }

  const erase = (id: number) =>
    eraseMember(gym, localOnly, photosDir, id, "Asked in writing", OWNER, at("2026-11-30"));

  // Every text value in every table of a database file that contains one of the values
  function findEverywhere(file: GymDatabase, values: string[]) {
    const tables = file.$client
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .pluck()
      .all() as string[];
    return tables.flatMap((table) =>
      (
        file.$client.prepare(`SELECT name FROM pragma_table_info(?)`).pluck().all(table) as string[]
      ).flatMap((column) =>
        values.flatMap((value) =>
          file.$client
            .prepare(`SELECT "${column}" AS found FROM "${table}" WHERE instr("${column}", ?) > 0`)
            .all(value)
            .map(() => `${table}.${column} holds ${value}`),
        ),
      ),
    );
  }

  it("leaves none of the member's personal values in any text column of either file, and deletes the photo", async () => {
    const ana = register("Ana Cruz");
    const ben = register("Ben Reyes", true, "0919 000 1111");
    // A history that put Ana's values in many places: a renamed name, two phone numbers, a
    // replaced photo, a move to the local-only file and back, and the start of her code in a
    // refused scan
    editMember(
      gym,
      localOnly,
      ana.id,
      editMemberSchema.parse({ name: "Ana C. Santos" }),
      OWNER,
      at("2026-09-02"),
    );
    editMember(
      gym,
      localOnly,
      ana.id,
      editMemberSchema.parse({ phone: "0918 765 4321" }),
      LEE,
      at("2026-09-02"),
    );
    saveMemberPhoto(
      gym,
      localOnly,
      photosDir,
      ana.id,
      Buffer.from("a face"),
      LEE,
      at("2026-09-02"),
    );
    saveMemberPhoto(
      gym,
      localOnly,
      photosDir,
      ana.id,
      Buffer.from("a newer face"),
      LEE,
      at("2026-09-02"),
    );
    const photoNames = sqlite
      .prepare("SELECT after FROM audit_personal_values WHERE field = 'photo'")
      .pluck()
      .all() as string[];
    const answers = { consentTextVersion: CONSENT_TEXT.version, reminders: false };
    changeConsents(
      gym,
      localOnly,
      photosDir,
      ana.id,
      { ...answers, onlineBackup: false },
      LEE,
      at("2026-09-03"),
    );
    changeConsents(
      gym,
      localOnly,
      photosDir,
      ana.id,
      { ...answers, onlineBackup: true },
      LEE,
      at("2026-09-03"),
    );
    // Never active, so the door refuses her as expired and keeps the start of what was scanned
    await scanAtDoor(
      gym,
      localOnly,
      photosDir,
      { deviceId, scannedValue: ana.code, address: null },
      at("2026-09-04"),
    );
    const anaValues = [
      "Ana Cruz",
      "Ana C. Santos",
      "09171234567",
      "09187654321",
      "ana@example.com",
      ana.code,
      ana.code.slice(0, 12),
      ...photoNames,
    ];
    expect(findEverywhere(gym, anaValues)).not.toEqual([]);

    expect(erase(ana.id)).toBe("erased");

    expect(findEverywhere(gym, anaValues)).toEqual([]);
    expect(findEverywhere(localOnly, anaValues)).toEqual([]);
    expect(readdirSync(join(photosDir, "online-backup"))).toEqual([]);
    // Ben is untouched
    expect(findMember(gym, localOnly, ben.id)).toMatchObject({ name: "Ben Reyes", code: ben.code });
    // Her audit rows stay, blanked and marked, so screens say "erased" instead of "empty"
    expect(
      sqlite.prepare("SELECT DISTINCT redacted, before, after FROM audit_personal_values").all(),
    ).toEqual([{ redacted: 1, before: null, after: null }]);
    expect(
      sqlite
        .prepare("SELECT action, account_name, reason FROM audit_log WHERE action = 'erase'")
        .all(),
    ).toEqual([{ action: "erase", account_name: "Jeyo", reason: "Asked in writing" }]);
  });

  it("keeps the member's payments and check-ins, so past daily totals don't change", () => {
    const ana = register("Ana Cruz");
    const day = "2026-09-15";
    renewMember(gym, normalEntry(LEE, at(day)), {
      memberId: ana.id,
      planId: monthly.id,
      method: "cash",
      referenceNumber: null,
    });
    checkInAtDesk(gym, ana.id, normalEntry(LEE, at(day, 11)));
    const report = () => {
      const { renewals, incomeCentavos } = membershipSection(gym, day);
      return { renewals, incomeCentavos, payments: paymentsOn(gym, day) };
    };
    const before = report();
    expect(before.incomeCentavos).toBe(80000);

    erase(ana.id);

    expect(report()).toEqual(before);
    expect(sqlite.prepare("SELECT member_id FROM check_ins").all()).toEqual([
      { member_id: ana.id },
    ]);
  });

  it("drops the member out of lists, search, and the door, and can't erase them twice", async () => {
    const ana = register("Ana Cruz", false);
    saveMemberPhoto(
      gym,
      localOnly,
      photosDir,
      ana.id,
      Buffer.from("a face"),
      LEE,
      at("2026-09-02"),
    );

    erase(ana.id);

    expect(findMember(gym, localOnly, ana.id)).toBeNull();
    expect(searchMembers(gym, localOnly, "ana")).toEqual([]);
    expect(listMembers(gym, localOnly, "2026-11-30")).toEqual([]);
    expect(localOnly.$client.prepare("SELECT count(*) AS n FROM member_details").get()).toEqual({
      n: 0,
    });
    expect(
      existsSync(join(photosDir, "local-only")) && readdirSync(join(photosDir, "local-only")),
    ).toEqual([]);
    const { result } = await scanAtDoor(
      gym,
      localOnly,
      photosDir,
      { deviceId, scannedValue: ana.code, address: null },
      at("2026-11-30"),
    );
    expect(result.reason).toBe("invalid_code");
    expect(erase(ana.id)).toBe("member_not_found");
    expect(erase(999)).toBe("member_not_found");
  });

  it("changes nothing when part of the erasure fails, so the owner can try again", () => {
    const ana = register("Ana Cruz");
    localOnly.$client.close();

    expect(() => erase(ana.id)).toThrow("The database connection is not open");

    expect(sqlite.prepare("SELECT erased, code FROM members").get()).toEqual({
      erased: 0,
      code: ana.code,
    });
    expect(sqlite.prepare("SELECT name FROM member_details").get()).toEqual({ name: "Ana Cruz" });
  });
});
