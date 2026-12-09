// The daily report route through real HTTP, signed in as staff. Who may call it is the permission
// matrix's job (permission-matrix.test.ts); the numbers are in daily-report.test.ts
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { startSession } from "../auth/sessions.ts";
import { checkInAtDesk } from "../checkins/checkin.service.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { registerMember } from "../members/members.service.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { normalEntry } from "../payments/entry-context.ts";

const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const DAY = "2026-09-15";
const at = (time: string) => new Date(`${DAY}T${time}+08:00`);

describe("daily report route", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let server: Server;
  let baseUrl: string;
  let staff: Record<string, string>;
  let ana: number;
  let ben: number;

  beforeEach(async () => {
    const opened = openTestDatabase();
    ({ sqlite, db: gym } = opened);
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    // Ana's details are in the gym database, and Ben's in the local-only file (KTD13)
    const member = (name: string, onlineBackup: boolean) =>
      registerMember(
        gym,
        opened.localOnlyDb,
        registerMemberSchema.parse({
          name,
          phone: "09171234567",
          email: "",
          consentTextVersion: CONSENT_TEXT.version,
          storeOnGymPc: true,
          onlineBackup,
          reminders: false,
        }),
        OWNER,
        at("07:00:00"),
      ).id;
    ana = member("Ana Cruz", true);
    ben = member("Ben Reyes", false);
    server = createApp({
      clientDir: "no-client",
      setupSecretFile: "no-secret",
      db: gym,
      localOnlyDb: opened.localOnlyDb,
      photosDir: "no-photos",
      dataDir: "no-data",
      certFile: "no-cert",
      updateCopiesDir: "no-copies",
    }).listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
    const { token, csrfToken } = startSession(gym, 2, new Date());
    staff = { Cookie: `__Host-jeyos-session=${token}`, "X-CSRF-Token": csrfToken };
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    sqlite.close();
  });

  const daily = (query: string) =>
    fetch(`${baseUrl}/api/reports/daily${query}`, { headers: staff });

  it("names members from both database files", async () => {
    carryOverExpiry(gym, ana, "2026-09-18", OWNER, at("08:00:00"));
    carryOverExpiry(gym, ben, "2026-09-20", OWNER, at("08:01:00"));
    checkInAtDesk(gym, ben, normalEntry(OWNER, at("09:00:00")));

    const response = await daily(`?date=${DAY}`);

    expect(response.status).toBe(200);
    const report = (await response.json()) as {
      manilaDate: string;
      closingTime: string;
      expiringSoon: unknown[];
      deskCheckIns: unknown[];
    };
    expect(report).toMatchObject({ manilaDate: DAY, closingTime: "21:00" });
    expect(report.expiringSoon).toEqual([
      { memberId: ana, expiresOn: "2026-09-18", name: "Ana Cruz" },
      { memberId: ben, expiresOn: "2026-09-20", name: "Ben Reyes" },
    ]);
    expect(report.deskCheckIns).toMatchObject([{ memberId: ben, name: "Ben Reyes" }]);
  });

  it.each([[""], ["?date=today"], ["?date=2026-02-30"]])(
    "refuses %j as the day, naming the date",
    async (query) => {
      const response = await daily(query);

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "invalid_request",
        details: { fields: { date: ["Enter a date like 2026-11-24"] } },
      });
    },
  );
});
