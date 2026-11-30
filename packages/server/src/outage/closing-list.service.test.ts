import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { registerMember } from "../members/members.service.ts";
import { closingTime } from "../reports/reports.service.ts";
import { readSetting } from "../settings/settings.ts";
import { closingList } from "./closing-list.service.ts";

const OWNER = { accountId: 1, displayName: "Jeyo" };
const REGISTERED = new Date("2026-09-01T01:00:00Z");

describe("closing list", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;

  beforeEach(() => {
    ({ sqlite, db: gym, localOnlyDb: localOnly } = openTestDatabase());
  });

  afterEach(() => {
    sqlite.close();
  });

  // A member active through expiresOn, or never active when it is null
  function member(name: string, expiresOn: string | null, onlineBackup = true): number {
    const form = registerMemberSchema.parse({
      name,
      phone: "09171234567",
      email: "",
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup,
      reminders: false,
    });
    const { id } = registerMember(gym, localOnly, form, OWNER, REGISTERED);
    if (expiresOn !== null) {
      carryOverExpiry(gym, id, expiresOn, OWNER, REGISTERED);
    }
    return id;
  }

  it("lists active and expiring-soon members by name, and leaves out expired, never-active, and erased ones", () => {
    member("Carla Reyes", "2026-10-30");
    // Kept only on the gym PC (KTD13), but still on the printed list
    member("Ana Cruz", "2026-09-18", false);
    member("Ben Santos", "2026-09-14");
    member("Dino Lim", null);
    const erased = member("Ed Tan", "2026-10-30");
    // What U8's erasure does to the member row: no code, marked erased (members_code_until_erased)
    sqlite.prepare("UPDATE members SET erased = 1, code = NULL WHERE id = ?").run(erased);

    expect(closingList(gym, localOnly, "2026-09-15")).toEqual([
      { id: 2, name: "Ana Cruz", expiresOn: "2026-09-18", status: "expiring_soon" },
      { id: 1, name: "Carla Reyes", expiresOn: "2026-10-30", status: "active" },
    ]);
  });

  it("asks for the list at 9:00 PM until the owner sets a closing time", () => {
    expect(readSetting(gym, closingTime)).toBe("21:00");
  });
});
