import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import {
  auditAfterOutageEntry,
  entryColumns,
  EntryRefusedError,
  entryRefusal,
  normalEntry,
} from "./entry-context.ts";
import type { EntryContext } from "./entry-context.ts";

// 9:00 AM on October 1 in Manila
const NOW = new Date("2026-10-01T01:00:00.000Z");
const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const STAFF = { accountId: 2, role: "staff", displayName: "Lee" } as const;

const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60 * 1000);
const hoursAgo = (hours: number) => minutesAgo(hours * 60);

function afterOutage(by: EntryContext["by"], occurredAt: Date): EntryContext {
  return { by, mode: "after_outage", occurredAt, enteredAt: NOW };
}

describe("entryRefusal (R48)", () => {
  it("takes a normal entry made now", () => {
    expect(entryRefusal(normalEntry(STAFF, NOW))).toBeNull();
  });

  it("takes a normal entry from a few minutes ago, and refuses an older one", () => {
    const at = (occurredAt: Date): EntryContext => ({ ...normalEntry(STAFF, NOW), occurredAt });

    expect(entryRefusal(at(minutesAgo(5)))).toBeNull();
    expect(entryRefusal(at(minutesAgo(6)))).toBe("entry_needs_after_outage");
    // The owner too: an old time is an after-outage entry, whoever types it
    expect(entryRefusal({ ...at(minutesAgo(6)), by: OWNER })).toBe("entry_needs_after_outage");
  });

  it("lets staff back-enter the last 24 hours, and no further", () => {
    expect(entryRefusal(afterOutage(STAFF, hoursAgo(2)))).toBeNull();
    expect(entryRefusal(afterOutage(STAFF, hoursAgo(24)))).toBeNull();
    expect(entryRefusal(afterOutage(STAFF, minutesAgo(24 * 60 + 1)))).toBe("entry_needs_owner");
  });

  it("covers AE13: refuses a staff entry from 30 hours ago and takes the owner's", () => {
    expect(entryRefusal(afterOutage(STAFF, hoursAgo(30)))).toBe("entry_needs_owner");
    expect(entryRefusal(afterOutage(OWNER, hoursAgo(30)))).toBeNull();
    expect(entryRefusal(afterOutage(OWNER, hoursAgo(24 * 60)))).toBeNull();
  });

  it("refuses a time in the future, for anyone", () => {
    const tomorrow = hoursAgo(-24);

    expect(entryRefusal(afterOutage(OWNER, tomorrow))).toBe("entry_in_future");
    expect(entryRefusal({ ...normalEntry(OWNER, NOW), occurredAt: minutesAgo(-1) })).toBe(
      "entry_in_future",
    );
  });
});

describe("entryColumns", () => {
  it("fills the record columns for a normal entry", () => {
    expect(entryColumns(normalEntry(STAFF, NOW))).toEqual({
      occurredAt: "2026-10-01T01:00:00.000Z",
      enteredAt: "2026-10-01T01:00:00.000Z",
      manilaDate: "2026-10-01",
      entryMode: "normal",
      enteredByAccountId: 2,
      enteredByName: "Lee",
    });
  });

  it("dates an after-outage entry by its original time, like AE12's paper renewal", () => {
    // 5:00 PM on September 30 in Manila, typed in at 9:00 AM on October 1
    const paperTime = new Date("2026-09-30T09:00:00.000Z");

    expect(entryColumns(afterOutage(STAFF, paperTime))).toEqual({
      occurredAt: "2026-09-30T09:00:00.000Z",
      enteredAt: "2026-10-01T01:00:00.000Z",
      manilaDate: "2026-09-30",
      entryMode: "after_outage",
      enteredByAccountId: 2,
      enteredByName: "Lee",
    });
  });

  it("throws the refusal as an error a route answers on its own", () => {
    const refused = (context: EntryContext) => {
      try {
        entryColumns(context);
      } catch (error) {
        return error;
      }
      return null;
    };

    expect(refused(afterOutage(STAFF, hoursAgo(30)))).toMatchObject({
      reason: "entry_needs_owner",
      status: 403,
      code: "entry_needs_owner",
    });
    expect(refused(afterOutage(OWNER, hoursAgo(-1)))).toMatchObject({ status: 422 });
    expect(refused({ ...normalEntry(STAFF, NOW), occurredAt: hoursAgo(1) })).toBeInstanceOf(
      EntryRefusedError,
    );
  });
});

describe("auditAfterOutageEntry", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;

  beforeEach(() => {
    ({ sqlite, db: gym } = openTestDatabase());
  });

  afterEach(() => {
    sqlite.close();
  });

  const record = { tableName: "payments", rowId: 7, after: { amountCentavos: 80000 } };

  it("writes a back_entry row dated by the original time", () => {
    gym.transaction(() => {
      auditAfterOutageEntry(gym, afterOutage(OWNER, hoursAgo(30)), record);
    });

    expect(
      sqlite
        .prepare(
          "SELECT table_name, row_id, action, account_name, record_manila_date, after_json FROM audit_log",
        )
        .all(),
    ).toEqual([
      {
        table_name: "payments",
        row_id: 7,
        action: "back_entry",
        account_name: "Jeyo",
        // 30 hours before 9:00 AM on October 1 is 3:00 AM on September 30, Manila time
        record_manila_date: "2026-09-30",
        after_json: JSON.stringify({ amountCentavos: 80000 }),
      },
    ]);
  });

  it("writes nothing for a normal entry", () => {
    gym.transaction(() => {
      auditAfterOutageEntry(gym, normalEntry(OWNER, NOW), record);
    });

    expect(sqlite.prepare("SELECT count(*) AS n FROM audit_log").get()).toEqual({ n: 0 });
  });
});
