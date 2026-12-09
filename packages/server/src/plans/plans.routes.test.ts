// The plan routes through real HTTP. Who may call them is the permission matrix's job
// (permission-matrix.test.ts); the rules for saving are in plans.service.test.ts
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { startSession } from "../auth/sessions.ts";
import { openTestDatabase } from "../db/test-database.ts";

// What the Plans screen sends
const MONTHLY = { name: "Monthly", price: "800", length: 1, lengthUnit: "month" };

describe("plan routes", () => {
  let sqlite: Database.Database;
  let server: Server;
  let baseUrl: string;
  let owner: Record<string, string>;
  let staff: Record<string, string>;

  beforeEach(async () => {
    const { db, localOnlyDb } = openTestDatabase();
    sqlite = db.$client;
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    server = createApp({
      clientDir: "no-client",
      setupSecretFile: "no-secret",
      db,
      localOnlyDb,
      photosDir: "no-photos",
      dataDir: "no-data",
      certFile: "no-cert",
      updateCopiesDir: "no-copies",
    }).listen(0);
    await new Promise((done) => server.once("listening", done));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
    const ownerSession = startSession(db, 1, new Date());
    owner = {
      Cookie: `__Host-jeyos-session=${ownerSession.token}`,
      "X-CSRF-Token": ownerSession.csrfToken,
    };
    const staffSession = startSession(db, 2, new Date());
    staff = {
      Cookie: `__Host-jeyos-session=${staffSession.token}`,
      "X-CSRF-Token": staffSession.csrfToken,
    };
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
    sqlite.close();
  });

  async function call(method: string, path: string, body?: unknown, as = owner) {
    const response = await fetch(`${baseUrl}/api/plans${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...as },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  it("lets the owner add, edit, and retire a plan, which staff then see", async () => {
    expect(await call("POST", "/", MONTHLY)).toEqual({
      status: 201,
      body: {
        id: 1,
        name: "Monthly",
        priceCentavos: 80000,
        length: 1,
        lengthUnit: "month",
        retired: false,
      },
    });
    expect(
      (await call("PATCH", "/1", { ...MONTHLY, price: "850", retired: true })).body,
    ).toMatchObject({ priceCentavos: 85000, retired: true });

    expect(await call("GET", "/", undefined, staff)).toMatchObject({
      status: 200,
      body: [{ name: "Monthly", priceCentavos: 85000, retired: true }],
    });
  });

  it("refuses staff adding or editing a plan (R4)", async () => {
    expect((await call("POST", "/", MONTHLY, staff)).status).toBe(403);
    await call("POST", "/", MONTHLY);
    expect((await call("PATCH", "/1", { ...MONTHLY, retired: true }, staff)).status).toBe(403);
    expect((await call("GET", "/")).body).toMatchObject([{ retired: false }]);
  });

  it("names a wrong field, a taken name, and a plan that doesn't exist", async () => {
    expect(await call("POST", "/", { ...MONTHLY, price: "0" })).toEqual({
      status: 400,
      body: {
        error: "invalid_request",
        details: { fields: { price: ["The price must be more than ₱0"] } },
      },
    });
    await call("POST", "/", MONTHLY);
    expect(await call("POST", "/", { ...MONTHLY, name: "monthly" })).toEqual({
      status: 409,
      body: { error: "name_taken" },
    });
    expect((await call("PATCH", "/9", { ...MONTHLY, retired: false })).status).toBe(404);
    expect((await call("PATCH", "/x", { ...MONTHLY, retired: false })).status).toBe(404);
  });

  it("lets the owner set the day-pass price, which staff can read", async () => {
    expect(await call("GET", "/day-pass-price", undefined, staff)).toEqual({
      status: 200,
      body: { priceCentavos: 8000 },
    });
    expect(await call("PATCH", "/day-pass-price", { price: "100" }, staff)).toMatchObject({
      status: 403,
    });
    expect(await call("PATCH", "/day-pass-price", { price: "100.50" })).toEqual({
      status: 200,
      body: { priceCentavos: 10050 },
    });
    expect((await call("GET", "/day-pass-price", undefined, staff)).body).toEqual({
      priceCentavos: 10050,
    });
  });
});
