// Day passes at the door and the desk (R20, AE5, KTD8, U9), against a real test database: the
// door takes a pass once on the day it was bought, and the desk lets the holder back in that day.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { doorEventsAfter } from "../events/desk-feed.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { sellDayPass, voidDayPass } from "../walkins/daypass.service.ts";
import { overrideRejection, scanAtDoor } from "./checkin.service.ts";

// Times in Manila, which is 8 hours ahead of UTC
const manila = (dayAndTime: string) => new Date(`${dayAndTime}+08:00`);
const SOLD = manila("2026-09-15T09:55:00");
const AT_10AM = manila("2026-09-15T10:00:00");
const AT_4PM = manila("2026-09-15T16:00:00");
const NEXT_DAY = manila("2026-09-16T10:00:00");
const OWNER = { accountId: 1, displayName: "Jeyo", role: "owner" as const };
const LEE = { accountId: 2, displayName: "Lee", role: "staff" as const };

describe("day passes at the door", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let photosDir: string;
  let deviceId: number;
  let pass: { id: number; token: string };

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
    photosDir = join(mkdtempSync(join(tmpdir(), "jeyos-daypass-test-")), "photos");
    const { id } = sellDayPass(
      gym,
      { method: "cash", referenceNumber: null },
      normalEntry(LEE, SOLD),
    );
    const row = sqlite.prepare("SELECT token FROM day_passes WHERE id = ?").get(id) as {
      token: string;
    };
    pass = { id, token: row.token };
  });

  afterEach(() => {
    sqlite.close();
    rmSync(join(photosDir, ".."), { recursive: true, force: true });
  });

  function scan(scannedValue: string, now: Date) {
    return scanAtDoor(gym, localOnly, photosDir, { deviceId, scannedValue, address: "::1" }, now);
  }
  const rows = (query: string) => sqlite.prepare(query).all();
  const lastRejectionId = () =>
    (sqlite.prepare("SELECT max(id) AS id FROM rejections").get() as { id: number }).id;

  it("AE5: refuses a pass bought on September 15 on its second scan that day and on September 16", async () => {
    expect((await scan(pass.token, AT_10AM)).result.accepted).toBe(true);

    expect((await scan(pass.token, AT_4PM)).result).toEqual({
      accepted: false,
      reason: "pass_not_valid",
      name: null,
      photo: null,
    });
    expect((await scan(pass.token, NEXT_DAY)).result.reason).toBe("pass_not_valid");
    // Each refusal is stored against the pass, for the desk (R58)
    expect(rows("SELECT reason, member_id, day_pass_id FROM rejections")).toEqual([
      { reason: "pass_not_valid", member_id: null, day_pass_id: pass.id },
      { reason: "pass_not_valid", member_id: null, day_pass_id: pass.id },
    ]);
  });

  it("accepts a pass's first scan on its purchase date, and the desk feed labels it a day pass", async () => {
    // Read in lower case, as a keyboard-style scanner may send it
    const { result } = await scan(` ${pass.token.toLowerCase()}\n`, AT_10AM);

    expect(result).toEqual({ accepted: true, reason: null, name: null, photo: null });
    expect(rows("SELECT kind, source, member_id, day_pass_id FROM check_ins")).toEqual([
      { kind: "scan_using", source: "door", member_id: null, day_pass_id: pass.id },
    ]);
    expect(doorEventsAfter(gym, localOnly, 0, "2026-09-15")).toEqual([
      expect.objectContaining({ accepted: true, dayPass: true, memberId: null, name: null }),
    ]);
  });

  it("lets the desk re-admit the holder later that day, recorded against the pass and Lee, without using the door entry", async () => {
    await scan(pass.token, AT_10AM);
    await scan(pass.token, AT_4PM);
    const rejectionId = lastRejectionId();

    expect(overrideRejection(gym, rejectionId, LEE, AT_4PM)).toBe("checked_in");
    expect(overrideRejection(gym, rejectionId, LEE, AT_4PM)).toBe("already_overridden");
    expect(
      rows(
        "SELECT kind, source, day_pass_id, entered_by_name, overridden_rejection_id FROM check_ins ORDER BY id",
      ),
    ).toEqual([
      {
        kind: "scan_using",
        source: "door",
        day_pass_id: pass.id,
        entered_by_name: null,
        overridden_rejection_id: null,
      },
      {
        kind: "override",
        source: "desk",
        day_pass_id: pass.id,
        entered_by_name: "Lee",
        overridden_rejection_id: rejectionId,
      },
    ]);
    expect(rows("SELECT action, account_name FROM audit_log WHERE action = 'override'")).toEqual([
      { action: "override", account_name: "Lee" },
    ]);
    // The door still takes the pass only once
    expect((await scan(pass.token, AT_4PM)).result.reason).toBe("pass_not_valid");
    // And the feed shows the rejection as already let in
    expect(doorEventsAfter(gym, localOnly, 0, "2026-09-15").at(1)).toMatchObject({
      dayPass: true,
      overridden: true,
    });
  });

  it("refuses a desk re-admission on the next day", async () => {
    await scan(pass.token, AT_10AM);
    await scan(pass.token, AT_4PM);
    const yesterdays = lastRejectionId();
    await scan(pass.token, NEXT_DAY);

    // Yesterday's rejection is over, and today's is for a pass bought yesterday
    expect(overrideRejection(gym, yesterdays, LEE, NEXT_DAY)).toBe("not_overridable");
    expect(overrideRejection(gym, lastRejectionId(), LEE, NEXT_DAY)).toBe("pass_not_valid");
    expect(rows("SELECT id FROM check_ins WHERE kind = 'override'")).toEqual([]);
  });

  it("refuses a voided pass at the door and at the desk (R47)", async () => {
    voidDayPass(gym, pass.id, OWNER, "Refunded");

    expect((await scan(pass.token, AT_10AM)).result.reason).toBe("pass_not_valid");
    expect(overrideRejection(gym, lastRejectionId(), LEE, AT_10AM)).toBe("pass_not_valid");
  });

  it("still calls a code that is neither a member nor a pass an invalid code", async () => {
    expect((await scan("0".repeat(32), AT_10AM)).result.reason).toBe("invalid_code");
  });
});
