// After a restore onto a replacement PC (U16 step 4): the gym database comes back from the bucket,
// but the local-only file never left the old PC (KTD13).
import { CONSENT_TEXT, editMemberSchema, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openLocalOnlyDatabase } from "../db/client.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { eraseMember } from "../members/erasure.ts";
import { editMember } from "../members/member-edits.ts";
import { findMember, registerMember, searchMembers } from "../members/members.service.ts";
import { markDetailsToReenter, REENTER_NAME } from "./restore.ts";

const NOW = new Date("2026-12-07T02:00:00.000Z");
const OWNER = { accountId: 1, displayName: "Jeyo", role: "owner" as const };
const LEE = { accountId: 2, displayName: "Lee", role: "staff" as const };

describe("markDetailsToReenter", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let oldLocalOnly: LocalOnlyDatabase;
  let restoredLocalOnly: LocalOnlyDatabase;

  beforeEach(() => {
    ({ sqlite, db: gym, localOnlyDb: oldLocalOnly } = openTestDatabase());
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    // The replacement PC starts with a new, empty local-only file
    restoredLocalOnly = openLocalOnlyDatabase(":memory:");
  });

  afterEach(() => {
    sqlite.close();
    oldLocalOnly.$client.close();
    restoredLocalOnly.$client.close();
  });

  function register(name: string, onlineBackup: boolean) {
    const form = registerMemberSchema.parse({
      name,
      phone: "0917 555 0101",
      email: "member@example.com",
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup,
      reminders: false,
    });
    return registerMember(gym, oldLocalOnly, form, OWNER, NOW).id;
  }

  it("brings back a declined member without name, contact details, or photo, for the desk to re-enter", () => {
    const zed = register("Zed Unique", false);
    // Before the fix, the app can't open them at all
    expect(findMember(gym, restoredLocalOnly, zed)).toBeNull();

    expect(markDetailsToReenter(gym, restoredLocalOnly)).toBe(1);

    expect(findMember(gym, restoredLocalOnly, zed)).toMatchObject({
      name: REENTER_NAME,
      phone: null,
      email: null,
      hasPhoto: false,
    });
    expect(searchMembers(gym, restoredLocalOnly, "re-enter").map(({ id }) => id)).toEqual([zed]);

    // Staff type the contact details again; a name needs the owner (R59)
    const phone = editMemberSchema.parse({ phone: "0917 555 0101" });
    expect(editMember(gym, restoredLocalOnly, zed, phone, LEE, NOW)).toBe("saved");
    const name = editMemberSchema.parse({ name: "Zed Unique" });
    expect(editMember(gym, restoredLocalOnly, zed, name, LEE, NOW)).toBe("name_needs_owner");
    expect(editMember(gym, restoredLocalOnly, zed, name, OWNER, NOW)).toBe("saved");
    expect(findMember(gym, restoredLocalOnly, zed)).toMatchObject({
      name: "Zed Unique",
      phone: "09175550101",
    });
  });

  it("leaves members who agreed to the backup and erased members alone, and adds nothing twice", () => {
    const ana = register("Ana Cruz", true);
    const gone = register("Gone Member", false);
    eraseMember(gym, oldLocalOnly, "no-photos", gone, "Asked in writing", OWNER, NOW);

    expect(markDetailsToReenter(gym, restoredLocalOnly)).toBe(0);
    expect(findMember(gym, restoredLocalOnly, ana)).toMatchObject({ name: "Ana Cruz" });
    expect(findMember(gym, restoredLocalOnly, gone)).toBeNull();

    register("Zed Unique", false);
    expect(markDetailsToReenter(gym, restoredLocalOnly)).toBe(1);
    expect(markDetailsToReenter(gym, restoredLocalOnly)).toBe(0);
  });
});
