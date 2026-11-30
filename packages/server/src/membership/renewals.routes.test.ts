// The renewal route through real HTTP, signed in as staff. Who may call it is the permission
// matrix's job; the saving and dating rules are in renewals.test.ts and domain expiry.test.ts
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.ts";
import { startSession } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { registerMember } from "../members/members.service.ts";
import { addPlan, editPlan } from "../plans/plans.service.ts";

const OWNER = { accountId: 1, displayName: "Jeyo" };
const MONTHLY = { name: "Monthly", price: "800", length: 1, lengthUnit: "month" } as const;

describe("renewal route", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let server: Server;
  let baseUrl: string;
  let staff: Record<string, string>;
  let memberId: number;

  beforeEach(async () => {
    const opened = openTestDatabase();
    ({ sqlite, db: gym } = opened);
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    const form = registerMemberSchema.parse({
      name: "Ana Cruz",
      phone: "09171234567",
      email: "",
      consentTextVersion: CONSENT_TEXT.version,
      storeOnGymPc: true,
      onlineBackup: true,
      reminders: false,
    });
    memberId = registerMember(gym, opened.localOnlyDb, form, OWNER, new Date()).id;
    addPlan(gym, MONTHLY);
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

  async function renew(body: object) {
    const response = await fetch(`${baseUrl}/api/renewals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...staff },
      body: JSON.stringify({ memberId, planId: 1, ...body }),
    });
    return { status: response.status, body: await response.json() };
  }

  it("renews a member paid by GCash and answers the new expiry", async () => {
    const { status, body } = await renew({ method: "gcash", referenceNumber: "1023 456 789" });

    expect(status).toBe(201);
    expect(body).toMatchObject({ renewalId: 1 });
    expect(sqlite.prepare("SELECT method, entered_by_name FROM payments").get()).toEqual({
      method: "gcash",
      entered_by_name: "Lee",
    });
  });

  it("names the reference box, and refuses a retired plan and a reference on file", async () => {
    expect(await renew({ method: "maya", referenceNumber: "" })).toEqual({
      status: 400,
      body: {
        error: "invalid_request",
        details: {
          fields: { referenceNumber: ["Type the reference number from the GCash or Maya receipt"] },
        },
      },
    });
    await renew({ method: "gcash", referenceNumber: "AB12" });
    expect(await renew({ method: "maya", referenceNumber: "ab 12" })).toEqual({
      status: 409,
      body: { error: "reference_on_file" },
    });
    editPlan(gym, 1, { ...MONTHLY, retired: true });
    expect(await renew({ method: "cash", referenceNumber: null })).toEqual({
      status: 409,
      body: { error: "plan_retired" },
    });
  });
});
