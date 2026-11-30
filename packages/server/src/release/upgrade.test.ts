// The update sequence from the plan's release diagram (KTD17, U20), on real database files in a
// temporary data folder: the pre-update copy, the upgrade with its checks and snapshots, the
// restore, and the 14-day removal. A real second release isn't needed: test-migrations.ts stands
// in for the previous release (this release's migrations less the newest) and the next one.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkInAtDesk } from "../checkins/checkin.service.ts";
import { openDatabase } from "../db/client.ts";
import type { GymDatabase } from "../db/client.ts";
import { registerMember } from "../members/members.service.ts";
import { carryOverExpiry, renewMember } from "../membership/ledger.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { addPlan } from "../plans/plans.service.ts";
import { sellDayPass } from "../walkins/daypass.service.ts";
import {
  confirmCopies,
  listCopies,
  readCopyRecord,
  removeExpiredCopies,
  restoreCopy,
  takePreUpdateCopy,
} from "./pre-update-copy.ts";
import type { DataFiles, MigrationFolders } from "./pre-update-copy.ts";
import { databaseSchemaVersion, releaseSchemaVersion } from "./schema-version.ts";
import { snapshot } from "./snapshot.ts";
import { nextRelease, previousRelease, THIS_RELEASE_MIGRATIONS } from "./test-migrations.ts";
import { upgrade } from "./upgrade.ts";

const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const CASH = { method: "cash", referenceNumber: null } as const;
// 10 AM in Manila on the day of the update
const NOW = new Date("2026-11-30T10:00:00+08:00");
const TODAY = "2026-11-30";
const DAY_MS = 24 * 60 * 60 * 1000;

describe("releases (KTD17)", () => {
  let folder: string;
  let files: DataFiles;
  // Ana's expiry was carried over from the logbook; Ben renewed today
  let ana: number;

  beforeEach(() => {
    // Normal entries must be from the last few minutes, so the clock reads the update day
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    folder = mkdtempSync(join(tmpdir(), "jeyos-release-test-"));
    files = {
      gymDbFile: join(folder, "gym.db"),
      localOnlyDbFile: join(folder, "local-only.db"),
      photosDir: join(folder, "photos"),
      updateCopiesDir: join(folder, "update-copies"),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(folder, { recursive: true, force: true });
  });

  // Runs fn on both files, then closes them, as the services stopping would
  function withFiles<T>(fn: (gym: GymDatabase, localOnly: GymDatabase) => T): T {
    const gym = drizzle({ client: openDatabase(files.gymDbFile) });
    const localOnly = drizzle({ client: openDatabase(files.localOnlyDbFile) });
    try {
      return fn(gym, localOnly);
    } finally {
      gym.$client.close();
      localOnly.$client.close();
    }
  }

  // A gym that has been running on the release with these migrations: members, a renewal, a day
  // pass, a check-in, and a photo
  function runningGym(migrations: MigrationFolders): void {
    withFiles((gym, localOnly) => {
      migrate(gym, { migrationsFolder: migrations.gym });
      migrate(localOnly, { migrationsFolder: migrations.localOnly });
      gym.$client.exec(
        "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (1, 'Jeyo', 'jeyo', 'owner', 'hash', 'argon2id')",
      );
      const register = (name: string) =>
        registerMember(
          gym,
          localOnly,
          registerMemberSchema.parse({
            name,
            phone: "09171234567",
            email: "",
            consentTextVersion: CONSENT_TEXT.version,
            storeOnGymPc: true,
            onlineBackup: true,
            reminders: false,
          }),
          OWNER,
          NOW,
        ).id;
      ana = register("Ana Cruz");
      const ben = register("Ben Reyes");
      carryOverExpiry(gym, ana, "2026-12-31", OWNER, NOW);
      addPlan(gym, { name: "Monthly", price: "800", length: 1, lengthUnit: "month" });
      renewMember(gym, normalEntry(OWNER, NOW), { memberId: ben, planId: 1, ...CASH });
      sellDayPass(gym, CASH, normalEntry(OWNER, NOW));
      checkInAtDesk(gym, ben, normalEntry(OWNER, NOW));
    });
    mkdirSync(files.photosDir);
    writeFileSync(join(files.photosDir, `${ana}-photo.webp`), "Ana's photo");
  }

  const snapshotNow = () => withFiles((gym) => snapshot(gym, TODAY));
  const gymVersion = () => withFiles((gym) => databaseSchemaVersion(gym.$client));
  const takeCopy = (migrations: MigrationFolders = THIS_RELEASE_MIGRATIONS) =>
    takePreUpdateCopy(files, migrations, "0.0.9", NOW);

  it("upgrades a database the previous release built, with every expiry and 90 days of totals unchanged", async () => {
    const previous = previousRelease(folder);
    runningGym(previous);
    // The previous release takes the copy and the before snapshot
    const copy = await takeCopy(previous);

    // The new release upgrades
    const result = upgrade(files, THIS_RELEASE_MIGRATIONS, []);

    expect(result).toEqual({ upgraded: true, folder: copy });
    expect(gymVersion()).toBe(releaseSchemaVersion(THIS_RELEASE_MIGRATIONS.gym));
    const record = readCopyRecord(copy);
    expect(record.after).toEqual(record.before);
    // The snapshot holds the day's real numbers, not just empty days
    expect(record.before).toMatchObject({
      [`expiry.${ana}`]: "2026-12-31",
      [`report.${TODAY}.takings.cashCentavos`]: 88000,
      [`report.${TODAY}.income.dayPassCentavos`]: 8000,
      [`report.${TODAY}.checkInCounts.atDesk`]: 1,
    });
    // 90 days, today and the 89 before it
    expect(record.before).toHaveProperty("report.2026-09-02.takings.totalCentavos", 0);
    expect(record.before).not.toHaveProperty("report.2026-09-01.takings.totalCentavos");
  });

  it("puts everything back when a migration fails midway, leaving the database exactly as it was", async () => {
    runningGym(THIS_RELEASE_MIGRATIONS);
    await takeCopy();
    const before = snapshotNow();
    const next = nextRelease(
      folder,
      [
        "CREATE TABLE next_release (id integer)",
        "UPDATE payments SET amount_centavos = 1",
        "INSERT INTO no_such_table VALUES (1)",
      ].join("\n--> statement-breakpoint\n"),
    );

    const result = upgrade(files, next, []);

    expect(result.upgraded).toBe(false);
    expect(result).toMatchObject({ problems: [expect.stringContaining("no such table")] });
    expect(gymVersion()).toBe(releaseSchemaVersion(THIS_RELEASE_MIGRATIONS.gym));
    expect(
      withFiles((gym) =>
        gym.$client.prepare("SELECT name FROM sqlite_master WHERE name = 'next_release'").get(),
      ),
    ).toBeUndefined();
    expect(snapshotNow()).toEqual(before);
  });

  it("restores the copy when a migration changes a total the release doesn't list", async () => {
    runningGym(THIS_RELEASE_MIGRATIONS);
    await takeCopy();
    // A migration that wrongly adds ₱1 to every day pass
    const next = nextRelease(
      folder,
      "UPDATE payments SET amount_centavos = amount_centavos + 100 WHERE kind = 'day_pass'",
    );

    const result = upgrade(files, next, []);

    expect(result.upgraded).toBe(false);
    expect(result).toMatchObject({
      problems: expect.arrayContaining([
        `report.${TODAY}.takings.cashCentavos was 88000, now 88100, and the release doesn't list that change`,
      ]) as unknown,
    });
    // Back on the copy: the old schema version and the old amounts
    expect(gymVersion()).toBe(releaseSchemaVersion(THIS_RELEASE_MIGRATIONS.gym));
    expect(snapshotNow()).toMatchObject({ [`report.${TODAY}.takings.cashCentavos`]: 88000 });
  });

  describe("a release that corrects an expiry on purpose", () => {
    const correction = () =>
      nextRelease(
        folder,
        `UPDATE carried_over_expiries SET expires_on = '2027-01-31' WHERE member_id = ${ana}`,
      );

    it("passes when its intended-changes list names the corrected expiry", async () => {
      runningGym(THIS_RELEASE_MIGRATIONS);
      await takeCopy();

      const result = upgrade(files, correction(), [
        {
          key: `expiry.${ana}`,
          before: "2026-12-31",
          after: "2027-01-31",
          why: "The logbook said January 31",
        },
      ]);

      expect(result.upgraded).toBe(true);
      expect(snapshotNow()).toMatchObject({ [`expiry.${ana}`]: "2027-01-31" });
    });

    it("restores the copy when the same change is missing from the list", async () => {
      runningGym(THIS_RELEASE_MIGRATIONS);
      await takeCopy();

      const result = upgrade(files, correction(), []);

      expect(result).toMatchObject({
        upgraded: false,
        problems: [
          `expiry.${ana} was 2026-12-31, now 2027-01-31, and the release doesn't list that change`,
        ],
      });
      expect(snapshotNow()).toMatchObject({ [`expiry.${ana}`]: "2026-12-31" });
    });
  });

  it("restores a copy taken with the services stopped to identical report totals and photos", async () => {
    runningGym(THIS_RELEASE_MIGRATIONS);
    const copy = await takeCopy();
    // Records entered after the copy, and a photo gone
    withFiles((gym) => sellDayPass(gym, CASH, normalEntry(OWNER, NOW)));
    rmSync(join(files.photosDir, `${ana}-photo.webp`));
    expect(snapshotNow()).not.toEqual(readCopyRecord(copy).before);

    restoreCopy(files, copy);

    expect(snapshotNow()).toEqual(readCopyRecord(copy).before);
    expect(readFileSync(join(files.photosDir, `${ana}-photo.webp`), "utf8")).toBe("Ana's photo");
  });

  it("removes a copy once 14 days have passed since its release was confirmed, and never before", async () => {
    runningGym(THIS_RELEASE_MIGRATIONS);
    const copy = await takeCopy();
    upgrade(files, THIS_RELEASE_MIGRATIONS, []);

    // Not confirmed yet: kept however old it is
    expect(
      removeExpiredCopies(files.updateCopiesDir, new Date(NOW.getTime() + 30 * DAY_MS)),
    ).toEqual([]);
    const confirmedAt = new Date(NOW.getTime() + DAY_MS);
    expect(confirmCopies(files.updateCopiesDir, confirmedAt)).toBe(1);
    expect(confirmCopies(files.updateCopiesDir, confirmedAt)).toBe(0);
    expect(
      removeExpiredCopies(files.updateCopiesDir, new Date(confirmedAt.getTime() + 14 * DAY_MS - 1)),
    ).toEqual([]);

    expect(
      removeExpiredCopies(files.updateCopiesDir, new Date(confirmedAt.getTime() + 14 * DAY_MS)),
    ).toEqual([copy]);
    expect(existsSync(copy)).toBe(false);
    expect(listCopies(files.updateCopiesDir)).toEqual([]);
  });

  it("takes the before snapshot only from the release that made the database", async () => {
    runningGym(previousRelease(folder));

    // This release's code would compute the before snapshot, which proves nothing
    await expect(takeCopy(THIS_RELEASE_MIGRATIONS)).rejects.toThrow(
      "Take the copy from the release that is running now",
    );
  });

  it("refuses to upgrade without a new pre-update copy", async () => {
    runningGym(THIS_RELEASE_MIGRATIONS);
    expect(() => upgrade(files, THIS_RELEASE_MIGRATIONS, [])).toThrow("No new pre-update copy");

    await takeCopy();
    upgrade(files, THIS_RELEASE_MIGRATIONS, []);

    // The copy belongs to the update that just passed
    expect(() => upgrade(files, THIS_RELEASE_MIGRATIONS, [])).toThrow("No new pre-update copy");
  });
});
