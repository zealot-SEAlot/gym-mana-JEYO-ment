// The day-pass routes through real HTTP, with Lee at the desk selling a pass the paired door
// tablet then scans. Who may call them is the permission matrix's job (permission-matrix.test.ts)
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { devices, walkInSection } from "@jeyos/domain";
import { manilaDate } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { hashToken, randomToken, startSession } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";

describe("day-pass routes", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let server: Server;
  let baseUrl: string;
  let folder: string;
  // Lee's browser at the desk, and the paired door tablet: cookie and CSRF token each
  let staff: Record<string, string>;
  let door: Record<string, string>;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-daypass-routes-test-"));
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
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    sqlite.close();
    rmSync(folder, { recursive: true, force: true });
  });

  function post(path: string, body: unknown, as: Record<string, string>) {
    return fetch(`${baseUrl}/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...as },
      body: JSON.stringify(body),
    });
  }

  it("Lee sells a pass, the walk-in scans in once, and the report data lists the payment and the entry", async () => {
    // U7's price route reads the same setting the sale charges
    const price = await fetch(`${baseUrl}/api/plans/day-pass-price`, { headers: staff });
    expect(await price.json()).toEqual({ priceCentavos: 8000 });

    // The amount the screen sends is ignored: only the method and reference are read (R4)
    const sold = await post(
      "/day-passes",
      { method: "cash", referenceNumber: null, amountCentavos: 1 },
      staff,
    );
    expect(sold.status).toBe(201);
    const today = manilaDate(new Date());
    expect(await sold.json()).toEqual({
      id: 1,
      paymentId: 1,
      validOn: today,
      amountCentavos: 8000,
    });

    // The slip's QR code, drawn by the server; the token is never sent as text
    const qr = await fetch(`${baseUrl}/api/day-passes/1/qr.svg`, { headers: staff });
    expect(qr.headers.get("Content-Type")).toMatch(/^image\/svg\+xml/);
    expect(await qr.text()).toMatch(/^<svg/);
    expect((await fetch(`${baseUrl}/api/day-passes/2/qr.svg`, { headers: staff })).status).toBe(
      404,
    );

    const { token } = sqlite.prepare("SELECT token FROM day_passes").get() as { token: string };
    const first = await post("/check-ins/scan", { scannedValue: token }, door);
    expect(await first.json()).toMatchObject({ accepted: true });
    const second = await post("/check-ins/scan", { scannedValue: token }, door);
    expect(await second.json()).toMatchObject({ accepted: false, reason: "pass_not_valid" });

    expect(walkInSection(gym, today)).toMatchObject({
      dayPasses: [{ dayPassId: 1, method: "cash", enteredByName: "Lee", readmissions: [] }],
      incomeCentavos: 8000,
    });
    expect(walkInSection(gym, today).dayPasses[0]!.enteredDoorAt).not.toBeNull();
  });

  it("refuses an e-wallet pass whose reference number is already on file", async () => {
    const gcash = { method: "gcash", referenceNumber: "1023 456 789" };
    expect((await post("/day-passes", gcash, staff)).status).toBe(201);

    const again = await post("/day-passes", { ...gcash, method: "maya" }, staff);

    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: "reference_on_file" });
  });

  it("names the reference box when an e-wallet pass has no reference number", async () => {
    const response = await post("/day-passes", { method: "gcash", referenceNumber: "" }, staff);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "invalid_request",
      details: { fields: { referenceNumber: [expect.any(String)] } },
    });
  });
});
