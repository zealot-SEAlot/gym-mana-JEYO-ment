import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openOnlineDatabase } from "../online-db.ts";
import { folderStore, restoreLatest } from "../restore-latest.ts";
import type { LiveCopy } from "../restore-latest.ts";
import { buildCopy, putCopy, testKeys } from "../test-copy.ts";
import type { TestMember } from "../test-copy.ts";
import type { ReminderEmail, ReminderSender } from "./providers.ts";
import { reminderEmail, sendReminders } from "./send.ts";

// Heartbeats as the gym PC writes them, in UTC: 4:10 PM in Manila on each day
const ON_DEC_6 = "2026-12-06T08:10:00.000Z";
const ON_DEC_7 = "2026-12-07T08:10:00.000Z";
const ON_DEC_8 = "2026-12-08T08:10:00.000Z";
const ON_DEC_11 = "2026-12-11T08:10:00.000Z";
const NOW = new Date("2026-12-11T09:00:00.000Z");

// Ana's last active day is December 10, so her first reminder is due on December 7
const ANA: TestMember = { id: 8, email: "ana@example.test", expiresOn: "2026-12-10" };

describe("the reminder job (R38, U19)", () => {
  let folder: string;
  let storeFolder: string;
  let dataDir: string;
  let keys: ReturnType<typeof testKeys>;
  let copy: LiveCopy;
  let onlineDb: Database.Database;
  let outbox: ReminderEmail[];
  let sender: ReminderSender;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-reminders-"));
    storeFolder = join(folder, "bucket");
    dataDir = join(folder, "data");
    mkdirSync(dataDir);
    keys = testKeys();
    copy = { db: null, problem: null };
    onlineDb = openOnlineDatabase(join(dataDir, "online.db"));
    outbox = [];
    sender = {
      send(email) {
        outbox.push(email);
        return Promise.resolve();
      },
    };
  });

  afterEach(() => {
    copy.db?.close();
    onlineDb.close();
    rmSync(folder, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  // The gym PC publishes a copy, and the service swaps it in as it does every five minutes
  const arrives = async (heartbeatAt: string, members: TestMember[]) => {
    putCopy(storeFolder, buildCopy({ heartbeatAt, members }), keys.privateKey);
    await restoreLatest(folderStore(storeFolder), keys.publicKey, dataDir, copy, onlineDb);
  };
  const run = (through: ReminderSender = sender) => sendReminders(onlineDb, copy, through, 3, NOW);
  const sendLog = () => onlineDb.prepare("SELECT * FROM reminder_sends").all();

  it("sends a due reminder with an up-to-date copy once, and a second run sends nothing", async () => {
    await arrives(ON_DEC_7, [ANA]);

    expect(await run()).toBe(1);
    expect(outbox).toEqual([
      {
        to: "ana@example.test",
        subject: "Your Jeyo's Hardhit Fitness Center membership",
        text: "Your Jeyo's Hardhit Fitness Center membership's last day is Dec 10, 2026. Renew at the front desk to keep training.",
      },
    ]);
    expect(sendLog()).toEqual([
      { member_id: 8, kind: "before", expires_on: "2026-12-10", sent_at: NOW.toISOString() },
    ]);

    expect(await run()).toBe(0);
    // A newer copy the next day changes nothing either
    await arrives(ON_DEC_8, [ANA]);
    expect(await run()).toBe(0);
    expect(outbox).toHaveLength(1);
  });

  it("waits while the newest heartbeat is before the reminder's due day, and sends once a newer copy arrives", async () => {
    // The gym PC was switched off on December 6, so the service still has that day's copy
    await arrives(ON_DEC_6, [ANA]);
    expect(await run()).toBe(0);

    // It comes back on December 11, after Ana's last day: only the expired reminder goes out
    await arrives(ON_DEC_11, [ANA]);
    expect(await run()).toBe(1);
    expect(outbox[0]?.text).toBe(
      "Your Jeyo's Hardhit Fitness Center membership's last day was Dec 10, 2026. Renew at the front desk to come back.",
    );
  });

  it("gives a member whose renewal appears in the copy no expiry reminder", async () => {
    await arrives(ON_DEC_7, [ANA]);
    await run();
    // Ana renewed for a month on December 9, and the December 11 copy shows it
    await arrives(ON_DEC_11, [{ ...ANA, expiresOn: "2027-01-10" }]);

    expect(await run()).toBe(0);
    expect(outbox.map((email) => email.text)).toEqual([expect.stringContaining("last day is")]);
  });

  it("gives an erased member no reminder and leaves no rows of theirs in the online-only database", async () => {
    const ben = { ...ANA, id: 9, email: "ben@example.test" };
    await arrives(ON_DEC_7, [ANA, ben]);
    await run();
    expect(sendLog()).toHaveLength(2);

    // The gym PC erased Ana, so its next copy leaves her out (R62, U8)
    await arrives(ON_DEC_11, [ben]);
    expect(onlineDb.prepare("SELECT member_id FROM reminder_sends").pluck().all()).toEqual([9]);

    outbox = [];
    await run();
    expect(outbox.map((email) => email.to)).toEqual(["ben@example.test"]);
  });

  it("gives a member who said no to reminders, or who has no email, nothing", async () => {
    await arrives(ON_DEC_7, [
      { ...ANA, reminders: false },
      { ...ANA, id: 9, email: null, phone: "09171234567" },
    ]);

    expect(await run()).toBe(0);
    expect(sendLog()).toEqual([]);
  });

  it("sends nothing before the first copy arrives", async () => {
    expect(await run()).toBe(0);
  });

  it("tries a refused reminder again at the next run, without the member's address in the log", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await arrives(ON_DEC_7, [ANA]);

    const refusing: ReminderSender = { send: () => Promise.reject(new Error("503")) };
    expect(await run(refusing)).toBe(0);
    expect(sendLog()).toEqual([]);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("ana@example.test");

    expect(await run()).toBe(1);
  });

  it("stops when a newer copy is swapped in mid-run, so the rest go by the newer copy", async () => {
    await arrives(ON_DEC_7, [ANA, { ...ANA, id: 9 }]);
    const swapping: ReminderSender = {
      async send(email) {
        outbox.push(email);
        // Member no. 9 renewed, and that copy arrives while the first email goes out
        await arrives(ON_DEC_8, [ANA, { ...ANA, id: 9, expiresOn: "2027-01-10" }]);
      },
    };

    expect(await run(swapping)).toBe(1);
    expect(await run()).toBe(0);
    expect(outbox).toHaveLength(1);
  });

  it("names the gym and the date only", () => {
    const email = reminderEmail({
      memberId: 8,
      kind: "before",
      expiresOn: "2026-12-10",
      email: "ana@example.test",
    });

    expect(email.text).not.toMatch(/\b8\b|ana/i);
  });
});
