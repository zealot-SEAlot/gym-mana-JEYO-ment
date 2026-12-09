// The check-in service against a real test database. The rules themselves are tested in
// packages/domain/src/checkins/rules.test.ts; these prove the service saves what they decide.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { registerMember } from "../members/members.service.ts";
import { preparePhoto, saveMemberPhoto } from "../members/photos.ts";
import { EntryRefusedError, normalEntry } from "../payments/entry-context.ts";
import { checkInAtDesk, overrideRejection, scanAtDoor, voidCheckIn } from "./checkin.service.ts";

// Times in Manila, which is 8 hours ahead of UTC
const manila = (dayAndTime: string) => new Date(`${dayAndTime}+08:00`);
const REGISTERED = manila("2026-09-01T09:00:00");
const AT_6AM = manila("2026-09-15T06:00:00");
const AT_6PM = manila("2026-09-15T18:00:00");
// The owner account openTestDatabase adds, and Lee at the desk
const OWNER = { accountId: 1, displayName: "Jeyo", role: "owner" as const };
const LEE = { accountId: 2, displayName: "Lee", role: "staff" as const };

describe("check-in service", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let photosDir: string;
  let deviceId: number;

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
    photosDir = join(mkdtempSync(join(tmpdir(), "jeyos-checkin-test-")), "photos");
  });

  afterEach(() => {
    sqlite.close();
    rmSync(join(photosDir, ".."), { recursive: true, force: true });
  });

  // A member registered on September 1, active through expiresOn when it is given
  function member(name: string, expiresOn: string | null = "2026-10-30") {
    const form = registerMemberSchema.parse({
      name,
      phone: "09171234567",
      email: "",
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup: true,
      reminders: false,
    });
    const registered = registerMember(gym, localOnly, form, OWNER, REGISTERED);
    if (expiresOn !== null) {
      carryOverExpiry(gym, registered.id, expiresOn, OWNER, REGISTERED);
    }
    return registered;
  }

  function scan(scannedValue: string, now: Date) {
    return scanAtDoor(gym, localOnly, photosDir, { deviceId, scannedValue, address: "::1" }, now);
  }

  const rows = (query: string) => sqlite.prepare(query).all();

  it("AE1: accepts a 6:00 AM scan, refuses a 6:00 PM one as already used today, and lets the desk override it under Lee's name", async () => {
    const ana = member("Ana Cruz");

    expect((await scan(ana.code, AT_6AM)).result).toMatchObject({ accepted: true, reason: null });
    expect((await scan(ana.code, AT_6PM)).result).toMatchObject({
      accepted: false,
      reason: "already_used_today",
      name: "Ana Cruz",
    });
    const [rejection] = rows("SELECT id FROM rejections") as { id: number }[];

    expect(overrideRejection(gym, rejection!.id, LEE, AT_6PM)).toBe("checked_in");
    expect(
      rows(
        "SELECT kind, source, entered_by_name, overridden_rejection_id FROM check_ins ORDER BY id",
      ),
    ).toEqual([
      { kind: "scan_using", source: "door", entered_by_name: null, overridden_rejection_id: null },
      {
        kind: "override",
        source: "desk",
        entered_by_name: "Lee",
        overridden_rejection_id: rejection!.id,
      },
    ]);
    // Overrides are audited (KTD9)
    expect(rows("SELECT action, account_name FROM audit_log WHERE action = 'override'")).toEqual([
      { action: "override", account_name: "Lee" },
    ]);
  });

  it("AE2: an accepted scan carries the member's own photo to the door", async () => {
    const ana = member("Ana Cruz");
    const jpeg = await preparePhoto(
      await sharp({ create: { width: 40, height: 40, channels: 3, background: "#808080" } })
        .jpeg()
        .toBuffer(),
    );
    saveMemberPhoto(gym, localOnly, photosDir, ana.id, jpeg!, OWNER, AT_6AM);

    const { result } = await scan(ana.code, AT_6AM);

    expect(result.photo).toBe(`data:image/jpeg;base64,${jpeg!.toString("base64")}`);

    // A power cut lost the file after its row was saved (photos.ts): the door shows no photo
    rmSync(photosDir, { recursive: true });
    expect((await scan(ana.code, AT_6PM)).result).toMatchObject({ name: "Ana Cruz", photo: null });
  });

  it("AE7: a member without a photo gets their name and result and no photo", async () => {
    const ana = member("Ana Cruz");

    expect((await scan(ana.code, AT_6AM)).result).toEqual({
      accepted: true,
      reason: null,
      name: "Ana Cruz",
      photo: null,
    });
  });

  it("AE15: of a desk check-in and a door scan at the same moment, only the first is accepted", async () => {
    const ana = member("Ana Cruz");

    expect(checkInAtDesk(gym, ana.id, normalEntry(LEE, AT_6AM))).toBe("checked_in");
    expect((await scan(ana.code, AT_6AM)).result.reason).toBe("already_used_today");
    expect(checkInAtDesk(gym, ana.id, normalEntry(LEE, AT_6AM))).toBe("already_used_today");
    expect(rows("SELECT count(*) AS n FROM check_ins")).toEqual([{ n: 1 }]);
  });

  it("refuses a second scan-using check-in at the database, whatever the service checked first", () => {
    const ana = member("Ana Cruz");
    checkInAtDesk(gym, ana.id, normalEntry(LEE, AT_6AM));

    expect(() =>
      sqlite.exec(
        `INSERT INTO check_ins (occurred_at, entered_at, manila_date, entry_mode, entered_by_account_id, entered_by_name, kind, source, member_id) VALUES ('${AT_6PM.toISOString()}', '${AT_6PM.toISOString()}', '2026-09-15', 'normal', 2, 'Lee', 'scan_using', 'desk', ${ana.id})`,
      ),
    ).toThrow(/UNIQUE constraint failed/);
  });

  it("refuses an expired member at the door with the renew reason, and at the desk", async () => {
    const ben = member("Ben Reyes", "2026-09-14");

    expect((await scan(ben.code, AT_6AM)).result).toMatchObject({
      accepted: false,
      reason: "expired",
      name: "Ben Reyes",
    });
    expect(checkInAtDesk(gym, ben.id, normalEntry(LEE, AT_6AM))).toBe("expired");
  });

  it("refuses a member never made active as expired", async () => {
    const carl = member("Carl Diaz", null);

    expect((await scan(carl.code, AT_6AM)).result.reason).toBe("expired");
  });

  it("refuses an unknown code as invalid, naming nobody and storing only 12 characters", async () => {
    const { result, memberId } = await scan("00000000000000000000000000000000", AT_6AM);

    expect(result).toEqual({ accepted: false, reason: "invalid_code", name: null, photo: null });
    expect(memberId).toBeNull();
    expect(rows("SELECT reason, scanned_value, member_id, manila_date FROM rejections")).toEqual([
      {
        reason: "invalid_code",
        scanned_value: "000000000000",
        member_id: null,
        manila_date: "2026-09-15",
      },
    ]);
  });

  it("stores a scan holding HTML as plain characters, shortened", async () => {
    await scan("<img src=x onerror=alert(1)>", AT_6AM);

    expect(rows("SELECT scanned_value FROM rejections")).toEqual([
      { scanned_value: "<img src=x o" },
    ]);
  });

  it("gives accepted and rejected scans one shared numbering, and records the tablet's last scan", async () => {
    const ana = member("Ana Cruz");

    const first = await scan(ana.code, AT_6AM);
    const second = await scan("nonsense", AT_6PM);

    expect(second.doorEventId).toBe(first.doorEventId + 1);
    expect(rows("SELECT door_event_id FROM check_ins")).toEqual([
      { door_event_id: first.doorEventId },
    ]);
    expect(rows("SELECT door_event_id FROM rejections")).toEqual([
      { door_event_id: second.doorEventId },
    ]);
    expect(rows("SELECT last_scan_at, last_scan_address FROM devices")).toEqual([
      { last_scan_at: AT_6PM.toISOString(), last_scan_address: "::1" },
    ]);
  });

  it("accepts a scan at 11:59:59 PM and another at 12:00:01 AM the next day", async () => {
    const ana = member("Ana Cruz");

    const lateNight = await scan(ana.code, manila("2026-09-15T23:59:59"));
    const justAfter = await scan(ana.code, manila("2026-09-16T00:00:01"));

    expect([lateNight.result.accepted, justAfter.result.accepted]).toEqual([true, true]);
    expect(rows("SELECT manila_date FROM check_ins ORDER BY id")).toEqual([
      { manila_date: "2026-09-15" },
      { manila_date: "2026-09-16" },
    ]);
  });

  it("refuses an erased or replaced code as invalid", async () => {
    const ana = member("Ana Cruz");
    sqlite.prepare("UPDATE members SET erased = 1, code = NULL WHERE id = ?").run(ana.id);

    expect((await scan(ana.code, AT_6AM)).result.reason).toBe("invalid_code");
  });

  describe("desk", () => {
    it("a desk check-in uses up the scan, so the later door scan is refused", async () => {
      const ana = member("Ana Cruz");

      expect(checkInAtDesk(gym, ana.id, normalEntry(LEE, AT_6AM))).toBe("checked_in");

      expect((await scan(ana.code, AT_6PM)).result.reason).toBe("already_used_today");
      expect(rows("SELECT kind, source, entered_by_name FROM check_ins")).toEqual([
        { kind: "scan_using", source: "desk", entered_by_name: "Lee" },
      ]);
    });

    it("answers not found for a member who doesn't exist", () => {
      expect(checkInAtDesk(gym, 999, normalEntry(LEE, AT_6AM))).toBe("member_not_found");
    });

    it("overrides a rejection once, and refuses one that isn't a same-day second visit", async () => {
      const ana = member("Ana Cruz");
      const ben = member("Ben Reyes", "2026-09-14");
      await scan(ana.code, AT_6AM);
      await scan(ana.code, AT_6PM);
      await scan(ben.code, AT_6PM);
      await scan("nonsense", AT_6PM);
      const [used, expired, invalid] = (
        rows("SELECT id FROM rejections ORDER BY id") as { id: number }[]
      ).map((row) => row.id);

      expect(overrideRejection(gym, used!, LEE, AT_6PM)).toBe("checked_in");
      expect(overrideRejection(gym, used!, OWNER, AT_6PM)).toBe("already_overridden");
      expect(overrideRejection(gym, expired!, LEE, AT_6PM)).toBe("not_overridable");
      expect(overrideRejection(gym, invalid!, LEE, AT_6PM)).toBe("not_overridable");
      expect(overrideRejection(gym, 999, LEE, AT_6PM)).toBe("rejection_not_found");
      // Yesterday's rejection can't let anyone in today
      expect(overrideRejection(gym, used!, LEE, manila("2026-09-16T07:00:00"))).toBe(
        "not_overridable",
      );
    });

    it("refuses to override for a member who expired since the rejection", async () => {
      const ana = member("Ana Cruz", "2026-09-15");
      await scan(ana.code, AT_6AM);
      await scan(ana.code, AT_6PM);
      const [rejection] = rows("SELECT id FROM rejections") as { id: number }[];
      // The owner voids the carried-over date that made her active
      sqlite.exec("UPDATE carried_over_expiries SET voided = 1");

      expect(overrideRejection(gym, rejection!.id, LEE, AT_6PM)).toBe("expired");
    });

    it("passes on any other refusal, like a PC clock that went back (KTD7)", async () => {
      const ana = member("Ana Cruz");
      await scan(ana.code, AT_6AM);
      await scan(ana.code, AT_6PM);
      const [rejection] = rows("SELECT id FROM rejections") as { id: number }[];

      // Earlier than the 6:00 AM check-in already saved
      expect(() =>
        overrideRejection(gym, rejection!.id, LEE, manila("2026-09-15T05:00:00")),
      ).toThrow("clock_behind");
    });
  });

  describe("after-outage entry and void (KTD19)", () => {
    const AT_7AM = manila("2026-09-15T07:00:00");
    const AT_9AM = manila("2026-09-15T09:00:00");
    // A check-in written on the paper log at occurredAt and typed in at enteredAt (R46)
    const paper = (by: typeof LEE | typeof OWNER, occurredAt: Date, enteredAt: Date) => ({
      by,
      mode: "after_outage" as const,
      occurredAt,
      enteredAt,
    });

    it("AE10: a 7:00 AM paper check-in entered at 9:00 AM keeps its time and day, and the later door scan is refused", async () => {
      const ana = member("Ana Cruz");

      expect(checkInAtDesk(gym, ana.id, paper(LEE, AT_7AM, AT_9AM))).toBe("checked_in");

      expect(
        rows(
          "SELECT occurred_at, entered_at, manila_date, entry_mode, kind, entered_by_name FROM check_ins",
        ),
      ).toEqual([
        {
          occurred_at: AT_7AM.toISOString(),
          entered_at: AT_9AM.toISOString(),
          manila_date: "2026-09-15",
          entry_mode: "after_outage",
          kind: "scan_using",
          entered_by_name: "Lee",
        },
      ]);
      // After-outage entries are audited; normal desk check-ins aren't (KTD9)
      expect(rows("SELECT action FROM audit_log WHERE table_name = 'check_ins'")).toEqual([
        { action: "back_entry" },
      ]);
      expect((await scan(ana.code, AT_6PM)).result.reason).toBe("already_used_today");
    });

    it("judges a paper entry by its own day: the member's expiry then, and that day's scan", () => {
      // Active through September 15 only, typed in early on the 16th
      const ana = member("Ana Cruz", "2026-09-15");
      const nextMorning = manila("2026-09-16T05:00:00");

      expect(checkInAtDesk(gym, ana.id, paper(LEE, AT_7AM, nextMorning))).toBe("checked_in");
      expect(checkInAtDesk(gym, ana.id, paper(LEE, AT_7AM, nextMorning))).toBe(
        "already_used_today",
      );
      expect(
        checkInAtDesk(gym, ana.id, paper(LEE, manila("2026-09-16T04:00:00"), nextMorning)),
      ).toBe("expired");
    });

    it("AE13: refuses a staff paper entry from 30 hours ago, saving nothing, and takes the owner's", () => {
      const ana = member("Ana Cruz");
      const thirtyHoursLater = new Date(AT_7AM.getTime() + 30 * 3_600_000);

      expect(() => checkInAtDesk(gym, ana.id, paper(LEE, AT_7AM, thirtyHoursLater))).toThrow(
        new EntryRefusedError("entry_needs_owner"),
      );
      expect(rows("SELECT count(*) AS n FROM check_ins")).toEqual([{ n: 0 }]);
      expect(checkInAtDesk(gym, ana.id, paper(OWNER, AT_7AM, thirtyHoursLater))).toBe("checked_in");
    });

    it("voiding a scan-using check-in frees the day's scan, keeps the override, and is audited once", async () => {
      const ana = member("Ana Cruz");
      await scan(ana.code, AT_6AM);
      await scan(ana.code, AT_6PM);
      const [rejection] = rows("SELECT id FROM rejections") as { id: number }[];
      overrideRejection(gym, rejection!.id, LEE, AT_6PM);
      const [doorCheckIn] = rows("SELECT id FROM check_ins WHERE source = 'door'") as {
        id: number;
      }[];

      expect(voidCheckIn(gym, doorCheckIn!.id, OWNER, "Scanned the wrong card")).toBe("voided");
      expect(voidCheckIn(gym, doorCheckIn!.id, OWNER, "Again")).toBe("already_voided");
      expect(voidCheckIn(gym, 999, OWNER, "No such")).toBe("check_in_not_found");

      expect((await scan(ana.code, manila("2026-09-15T19:00:00"))).result.accepted).toBe(true);
      expect(rows("SELECT kind, voided FROM check_ins ORDER BY id")).toEqual([
        { kind: "scan_using", voided: 1 },
        { kind: "override", voided: 0 },
        { kind: "scan_using", voided: 0 },
      ]);
      expect(
        rows("SELECT reason, before_json, after_json FROM audit_log WHERE action = 'void'"),
      ).toEqual([
        {
          reason: "Scanned the wrong card",
          before_json: '{"voided":false}',
          after_json: '{"voided":true}',
        },
      ]);
    });
  });
});
