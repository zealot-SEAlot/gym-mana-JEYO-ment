// The insights routes through real HTTP, signed in as the owner, with demo mode off and on (R33).
// Who may call them is the permission matrix's job (permission-matrix.test.ts); the numbers are
// in insights.service.test.ts and the domain's rule tests.
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { devices } from "@jeyos/domain";
import { CONSENT_TEXT, DEFAULT_INSIGHT_SETTINGS, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { hashToken, randomToken, startSession } from "../auth/sessions.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { registerMember } from "../members/members.service.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { demoDatabase } from "./demo-data.ts";
import type { InsightSource } from "./insights.service.ts";

const OWNER = { accountId: 1, displayName: "Jeyo" };

describe("insights routes", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let server: Server | undefined;
  let baseUrl: string;
  let owner: Record<string, string>;

  beforeEach(() => {
    ({ sqlite, db: gym, localOnlyDb: localOnly } = openTestDatabase());
    const session = startSession(gym, 1, new Date());
    owner = {
      "Content-Type": "application/json",
      Cookie: `__Host-jeyos-session=${session.token}`,
      "X-CSRF-Token": session.csrfToken,
    };
  });

  afterEach(async () => {
    if (server !== undefined) {
      await new Promise((done) => server!.close(done));
    }
    sqlite.close();
  });

  async function start(insightsDemo?: InsightSource) {
    server = createApp({
      clientDir: "no-client",
      setupSecretFile: "no-secret",
      db: gym,
      localOnlyDb: localOnly,
      photosDir: "no-photos",
      dataDir: "no-data",
      certFile: "no-cert",
      updateCopiesDir: "no-copies",
      insightsDemo,
    }).listen(0);
    await new Promise((done) => server!.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  }

  const get = async (path: string) =>
    (await fetch(`${baseUrl}/api/insights${path}`, { headers: owner })).json() as Promise<{
      demo: boolean;
      rules: unknown;
      members: { name: string; verdict: string }[];
    }>;

  it("reads the gym's own records, with the KTD12 numbers until the owner changes them", async () => {
    await start();

    expect(await get("")).toMatchObject({
      demo: false,
      rules: DEFAULT_INSIGHT_SETTINGS,
      members: [],
      products: [],
    });
    expect(await get("/demo-mode")).toEqual({ demo: false });
  });

  it("saves the owner's numbers and uses them", async () => {
    await start();
    const rules = { ...DEFAULT_INSIGHT_SETTINGS, dropPercent: 60, reorderDays: 10 };

    const saved = await fetch(`${baseUrl}/api/insights/rules`, {
      method: "PATCH",
      headers: owner,
      body: JSON.stringify(rules),
    });

    expect(saved.status).toBe(200);
    expect((await get("")).rules).toEqual(rules);
  });

  it("refuses numbers that leave no usual weeks to compare with", async () => {
    await start();

    const refused = await fetch(`${baseUrl}/api/insights/rules`, {
      method: "PATCH",
      headers: owner,
      body: JSON.stringify({ ...DEFAULT_INSIGHT_SETTINGS, historyWeeks: 2 }),
    });

    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: "invalid_request",
      details: { fields: { historyWeeks: ["Use more weeks than the recent days cover"] } },
    });
  });

  it("in demo mode, reads the demo database while a door scan still writes to the real one", async () => {
    const demo = demoDatabase(new Date());
    const demoVisits = () => demo.gym.$client.prepare("SELECT count(*) AS n FROM check_ins").get();
    const before = demoVisits();
    await start(demo);
    // Ana is a real member, registered a minute ago so her scan comes after it (the clock guard)
    const aMinuteAgo = new Date(Date.now() - 60_000);
    const ana = registerMember(
      gym,
      localOnly,
      registerMemberSchema.parse({
        name: "Ana Cruz",
        phone: "09171234567",
        email: "",
        consentTextVersion: CONSENT_TEXT.version,
        storeOnGymPc: true,
        onlineBackup: true,
        reminders: false,
      }),
      OWNER,
      aMinuteAgo,
    );
    carryOverExpiry(gym, ana.id, "2099-12-31", OWNER, aMinuteAgo);
    const token = randomToken();
    const csrfToken = randomToken();
    gym
      .insert(devices)
      .values({ tokenHash: hashToken(token), csrfToken, pairedAt: new Date().toISOString() })
      .run();

    const insights = await get("");
    const scan = await fetch(`${baseUrl}/api/check-ins/scan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `__Host-jeyos-device=${token}`,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({ scannedValue: ana.code }),
    });

    expect(insights.demo).toBe(true);
    expect(insights.members.map(({ name }) => name)).toContain("Ben Dizon");
    expect(insights.members.map(({ name }) => name)).not.toContain("Ana Cruz");
    expect(await get("/demo-mode")).toEqual({ demo: true });
    expect(await scan.json()).toMatchObject({ accepted: true, name: "Ana Cruz" });
    expect(sqlite.prepare("SELECT member_id AS memberId FROM check_ins").all()).toEqual([
      { memberId: ana.id },
    ]);
    expect(demoVisits()).toEqual(before);
  });
});
