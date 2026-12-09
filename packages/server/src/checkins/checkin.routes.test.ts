// The check-in routes through real HTTP: the paired door tablet scanning, and Lee at the desk.
// Who may call them is the permission matrix's job (permission-matrix.test.ts); the rules for
// saving are in checkin.service.test.ts
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { devices } from "@jeyos/domain";
import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { hashToken, randomToken, startSession } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { registerMember } from "../members/members.service.ts";

const OWNER = { accountId: 1, displayName: "Jeyo" };

describe("check-in routes", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let server: Server;
  let baseUrl: string;
  let folder: string;
  // Lee's browser at the desk, and the paired door tablet: cookie and CSRF token each
  let staff: Record<string, string>;
  let door: Record<string, string>;
  let ana: { id: number; code: string };

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-checkin-routes-test-"));
    const opened = openTestDatabase();
    ({ sqlite, db: gym } = opened);
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    server = createApp({
      clientDir: "no-client",
      setupSecretFile: "no-secret",
      db: gym,
      localOnlyDb: opened.localOnlyDb,
      photosDir: join(folder, "photos"),
      dataDir: "no-data",
      certFile: "no-cert",
      updateCopiesDir: "no-copies",
    }).listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;

    const session = startSession(gym, 2, new Date());
    staff = { Cookie: `__Host-jeyos-session=${session.token}`, "X-CSRF-Token": session.csrfToken };
    const token = randomToken();
    const csrfToken = randomToken();
    gym
      .insert(devices)
      .values({ tokenHash: hashToken(token), csrfToken, pairedAt: new Date().toISOString() })
      .run();
    door = { Cookie: `__Host-jeyos-device=${token}`, "X-CSRF-Token": csrfToken };

    // Registered a minute ago, so today's check-ins come after it (the clock guard, KTD7)
    const aMinuteAgo = new Date(Date.now() - 60_000);
    const form = registerMemberSchema.parse({
      name: "Ana Cruz",
      phone: "0917 123 4567",
      email: "ana@example.com",
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup: true,
      reminders: false,
    });
    ana = registerMember(gym, opened.localOnlyDb, form, OWNER, aMinuteAgo);
    carryOverExpiry(gym, ana.id, "2099-12-31", OWNER, aMinuteAgo);
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    sqlite.close();
    rmSync(folder, { recursive: true, force: true });
  });

  function call(path: string, body: unknown, as: Record<string, string>) {
    return fetch(`${baseUrl}/api/check-ins${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...as },
      body: JSON.stringify(body),
    });
  }

  it("answers the door with only the name, photo, and result: no member ID or contact details", async () => {
    const response = await call("/scan", { scannedValue: ana.code }, door);

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      accepted: true,
      reason: null,
      name: "Ana Cruz",
      photo: null,
    });
    expect(text).not.toContain("0917");
    expect(text).not.toContain("ana@example.com");
  });

  it("refuses a scan without a device token", async () => {
    const response = await call("/scan", { scannedValue: ana.code }, {});

    expect(response.status).toBe(401);
    expect(sqlite.prepare("SELECT count(*) AS n FROM door_events").get()).toEqual({ n: 0 });
  });

  it("AE15: a door scan and a desk check-in sent at the same moment give exactly one check-in", async () => {
    const [scanned, desk] = await Promise.all([
      call("/scan", { scannedValue: ana.code }, door),
      call("/", { memberId: ana.id }, staff),
    ]);
    const scan = (await scanned.json()) as { accepted: boolean; reason: string | null };

    // Exactly one of the two got in, and the other heard "already used today"
    expect(scan.accepted).toBe(desk.status !== 201);
    const loser = scan.accepted ? ((await desk.json()) as { error: string }).error : scan.reason;
    expect(loser).toBe("already_used_today");
    expect(sqlite.prepare("SELECT count(*) AS n FROM check_ins").get()).toEqual({ n: 1 });
  });

  it("checks a member in at the desk, then refuses a second time, a stranger, and a bad body", async () => {
    expect((await call("/", { memberId: ana.id }, staff)).status).toBe(201);

    const again = await call("/", { memberId: ana.id }, staff);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "already_used_today" });
    const stranger = await call("/", { memberId: 999 }, staff);
    expect(stranger.status).toBe(404);
    expect(await stranger.json()).toEqual({ error: "member_not_found" });
    expect((await call("/", { memberId: "1" }, staff)).status).toBe(400);
  });

  it("overrides the door's already-used rejection once, from the desk", async () => {
    await call("/scan", { scannedValue: ana.code }, door);
    await call("/scan", { scannedValue: ana.code }, door);
    const { id } = sqlite.prepare("SELECT id FROM rejections").get() as { id: number };

    expect((await call("/overrides", { rejectionId: id }, staff)).status).toBe(201);
    const twice = await call("/overrides", { rejectionId: id }, staff);
    expect(twice.status).toBe(409);
    expect(await twice.json()).toEqual({ error: "already_overridden" });
    expect((await call("/overrides", { rejectionId: 999 }, staff)).status).toBe(404);
  });

  it("limits each tablet to 30 scans a minute", async () => {
    for (let scan = 0; scan < 30; scan++) {
      expect((await call("/scan", { scannedValue: "nonsense" }, door)).status).toBe(200);
    }

    const response = await call("/scan", { scannedValue: "nonsense" }, door);
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
  });
});
