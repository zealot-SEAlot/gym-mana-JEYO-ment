// The payment routes through real HTTP, signed in as staff. Who may call them is the permission
// matrix's job (permission-matrix.test.ts); the rules for saving are in payments.service.test.ts
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { manilaDate } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { startSession } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { normalEntry } from "./entry-context.ts";
import { recordPayment } from "./payments.service.ts";

const STAFF = { accountId: 2, role: "staff", displayName: "Lee" } as const;

describe("payment routes", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let server: Server;
  let baseUrl: string;
  // Lee's browser at the desk: session cookie and CSRF token
  let staff: Record<string, string>;

  beforeEach(async () => {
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

  const list = (query: string) => fetch(`${baseUrl}/api/payments${query}`, { headers: staff });

  it("shows a day's cash and GCash payments with method, reference, and staff name", async () => {
    const now = new Date();
    gym.transaction(() => {
      recordPayment(gym, normalEntry(STAFF, now), {
        kind: "membership",
        amountCentavos: 80000,
        method: "cash",
        referenceNumber: null,
      });
      recordPayment(gym, normalEntry(STAFF, now), {
        kind: "day_pass",
        amountCentavos: 10000,
        method: "gcash",
        referenceNumber: "1023 456 789",
      });
    });

    const response = await list(`?date=${manilaDate(now)}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject([
      { method: "cash", amountCentavos: 80000, referenceNumber: null, enteredByName: "Lee" },
      {
        method: "gcash",
        amountCentavos: 10000,
        referenceNumber: "1023 456 789",
        enteredByName: "Lee",
      },
    ]);
    // Another day has none
    expect(await (await list("?date=2020-01-01")).json()).toEqual([]);
  });

  it.each([[""], ["?date=yesterday"], ["?date=2026-02-30"]])(
    "refuses %j as the day, naming the date",
    async (query) => {
      const response = await list(query);

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "invalid_request",
        details: { fields: { date: ["Enter a date like 2026-11-24"] } },
      });
    },
  );
});
