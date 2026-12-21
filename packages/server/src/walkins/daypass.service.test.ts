// Selling, voiding, and back-entering day passes, and the walk-in report section, against a real
// test database. The door's rules for passes are in checkins/daypass-checkin.test.ts.
import { walkInSection } from "@jeyos/domain";
import type { Payment } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { EntryRefusedError, normalEntry } from "../payments/entry-context.ts";
import type { EntryContext } from "../payments/entry-context.ts";
import { dayPassPrice } from "../plans/plans.service.ts";
import { writeSetting } from "../settings/settings.ts";
import { passOnDay, sellDayPass, voidDayPass } from "./daypass.service.ts";

// Times in Manila, which is 8 hours ahead of UTC
const manila = (dayAndTime: string) => new Date(`${dayAndTime}+08:00`);
const AT_10AM = manila("2026-09-15T10:00:00");
// The owner account openTestDatabase adds, and Lee at the desk
const OWNER = { accountId: 1, displayName: "Jeyo", role: "owner" as const };
const LEE = { accountId: 2, displayName: "Lee", role: "staff" as const };

const CASH: Payment = { method: "cash", referenceNumber: null };
const GCASH: Payment = { method: "gcash", referenceNumber: "1023 456 789" };

describe("day passes", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;

  beforeEach(() => {
    ({ sqlite, db: gym } = openTestDatabase());
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
  });

  afterEach(() => {
    sqlite.close();
  });

  const sell = (payment: Payment = CASH, context: EntryContext = normalEntry(LEE, AT_10AM)) =>
    sellDayPass(gym, payment, context);
  const rows = (query: string) => sqlite.prepare(query).all();

  it("sells a pass at the owner's price, with its payment under Lee's name, good for that Manila day (R19)", () => {
    const sold = sell();

    expect(sold).toEqual({ id: 1, paymentId: 1, validOn: "2026-09-15", amountCentavos: 8000 });
    expect(
      rows("SELECT kind, amount_centavos, method, entered_by_name, manila_date FROM payments"),
    ).toEqual([
      {
        kind: "day_pass",
        amount_centavos: 8000,
        method: "cash",
        entered_by_name: "Lee",
        manila_date: "2026-09-15",
      },
    ]);
    // A 128-bit random token in the same form as a member code (R53)
    const [pass] = rows("SELECT token, payment_id FROM day_passes") as {
      token: string;
      payment_id: number;
    }[];
    expect(pass!.token).toMatch(/^[0-9A-F]{32}$/);
    expect(pass!.payment_id).toBe(1);
    expect(sell().id).toBe(2);
    expect(
      new Set(rows("SELECT token FROM day_passes").map((row) => JSON.stringify(row))).size,
    ).toBe(2);
  });

  it("charges a new price only on passes sold after the owner changes it", () => {
    sell();
    writeSetting(gym, dayPassPrice, 10000, OWNER.accountId);
    sell();

    expect(rows("SELECT amount_centavos FROM payments ORDER BY id")).toEqual([
      { amount_centavos: 8000 },
      { amount_centavos: 10000 },
    ]);
  });

  it("refuses a pass paid by e-wallet with a reference number already on file, and saves no pass", () => {
    sell(GCASH);

    expect(() => sell({ method: "maya", referenceNumber: "1023456789" })).toThrow(
      expect.objectContaining({ status: 409, code: "reference_on_file" }),
    );
    expect(rows("SELECT id FROM day_passes")).toEqual([{ id: 1 }]);
    expect(rows("SELECT id FROM payments")).toEqual([{ id: 1 }]);
  });

  it("back-enters a pass from the paper log on its own day, with a back_entry audit row (KTD19)", () => {
    const yesterday = manila("2026-09-14T17:00:00");
    const sold = sell(CASH, {
      by: LEE,
      mode: "after_outage",
      occurredAt: yesterday,
      enteredAt: AT_10AM,
    });

    expect(sold.validOn).toBe("2026-09-14");
    expect(rows("SELECT table_name, action, account_name FROM audit_log ORDER BY id")).toEqual([
      { table_name: "payments", action: "back_entry", account_name: "Lee" },
      { table_name: "day_passes", action: "back_entry", account_name: "Lee" },
    ]);
  });

  it("refuses a normal sale dated an hour ago, saving nothing (R48)", () => {
    expect(() =>
      sell(CASH, {
        by: LEE,
        mode: "normal",
        occurredAt: manila("2026-09-15T09:00:00"),
        enteredAt: AT_10AM,
      }),
    ).toThrow(EntryRefusedError);
    expect(rows("SELECT id FROM payments")).toEqual([]);
  });

  it("voids a pass together with its payment, once, so the pass is no longer valid (R47)", () => {
    const { id } = sell();

    expect(voidDayPass(gym, id, OWNER, "Sold twice by mistake")).toBe("voided");
    expect(voidDayPass(gym, id, OWNER, "Again")).toBe("already_voided");
    expect(voidDayPass(gym, 99, OWNER, "No such pass")).toBe("day_pass_not_found");
    expect(passOnDay(gym, id).voided).toBe(true);
    expect(rows("SELECT voided FROM payments")).toEqual([{ voided: 1 }]);
    expect(rows("SELECT table_name, action, reason FROM audit_log ORDER BY id")).toEqual([
      { table_name: "day_passes", action: "void", reason: "Sold twice by mistake" },
      { table_name: "payments", action: "void", reason: "Sold twice by mistake" },
    ]);
  });

  it("treats a pass whose payment alone was voided as voided (R47)", () => {
    const { id } = sell();
    sqlite.exec("UPDATE payments SET voided = 1");

    expect(passOnDay(gym, id).voided).toBe(true);
  });

  describe("walk-in report section (R21)", () => {
    it("lists each pass's payment, door entry, and desk re-admissions, leaving out voided ones", () => {
      const first = sell(GCASH);
      const second = sell();
      const voided = sell();
      voidDayPass(gym, voided.id, OWNER, "Mistake");
      sqlite.exec(`
        INSERT INTO door_events (id) VALUES (1);
        INSERT INTO check_ins (occurred_at, entered_at, manila_date, entry_mode, kind, source, day_pass_id, door_event_id)
          VALUES ('2026-09-15T02:05:00.000Z', '2026-09-15T02:05:00.000Z', '2026-09-15', 'normal', 'scan_using', 'door', ${first.id}, 1);
        INSERT INTO check_ins (occurred_at, entered_at, manila_date, entry_mode, entered_by_account_id, entered_by_name, kind, source, day_pass_id)
          VALUES ('2026-09-15T06:00:00.000Z', '2026-09-15T06:00:00.000Z', '2026-09-15', 'normal', 2, 'Lee', 'override', 'desk', ${first.id});
      `);

      expect(walkInSection(gym, "2026-09-15")).toEqual({
        dayPasses: [
          {
            dayPassId: first.id,
            amountCentavos: 8000,
            method: "gcash",
            referenceNumber: "1023 456 789",
            occurredAt: "2026-09-15T02:00:00.000Z",
            entryMode: "normal",
            enteredByName: "Lee",
            enteredDoorAt: "2026-09-15T02:05:00.000Z",
            readmissions: [{ occurredAt: "2026-09-15T06:00:00.000Z", enteredByName: "Lee" }],
          },
          expect.objectContaining({ dayPassId: second.id, enteredDoorAt: null, readmissions: [] }),
        ],
        incomeCentavos: 16000,
      });
      expect(walkInSection(gym, "2026-09-16")).toEqual({ dayPasses: [], incomeCentavos: 0 });
    });
  });
});
