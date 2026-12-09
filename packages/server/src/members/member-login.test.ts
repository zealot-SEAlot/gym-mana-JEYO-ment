import { createDecipheriv } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DOOR_CODE_WRAP } from "@jeyos/domain";
import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.ts";
import { hashPassword, verifyPassword } from "../auth/passwords.ts";
import { startSession } from "../auth/sessions.ts";
import { buildPublishedCopy } from "../backup/publish.ts";
import { checkInAtDesk } from "../checkins/checkin.service.ts";
import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { carryOverExpiry } from "../membership/ledger.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { addProduct } from "../sales/products.service.ts";
import { recordSale } from "../sales/sales.service.ts";
import { eraseMember } from "./erasure.ts";
import { ACCESS_CODE_MINUTES, wrapKeyFrom } from "./member-login.ts";
import { changeConsents, replaceCode } from "./member-edits.ts";
import { findMember, registerMember } from "./members.service.ts";

// The real hashing, watched, so a test can see that a wrong code never reaches it
vi.mock("../auth/passwords.ts", async (original) => {
  const real = await original<typeof import("../auth/passwords.ts")>();
  return { ...real, hashPassword: vi.fn(real.hashPassword) };
});

const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const PASSWORD = "ana's long password";

interface PublishedLogin {
  password_hash: string;
  password_hash_method: "argon2id" | "bcrypt";
  wrap_salt: string;
  wrapped_code: string;
}

/** What the hosted service does with a typed password: work out the key and open the code. */
async function unwrap(login: PublishedLogin, password: string, memberId: number) {
  const key = await wrapKeyFrom(password, Buffer.from(login.wrap_salt, "base64"));
  const blob = Buffer.from(login.wrapped_code, "base64");
  const { keyBytes, nonceBytes, tagBytes } = DOOR_CODE_WRAP;
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key.subarray(0, keyBytes),
    blob.subarray(0, nonceBytes),
  );
  decipher.setAAD(Buffer.from(String(memberId)));
  decipher.setAuthTag(blob.subarray(nonceBytes, nonceBytes + tagBytes));
  return Buffer.concat([
    decipher.update(blob.subarray(nonceBytes + tagBytes)),
    decipher.final(),
  ]).toString("utf8");
}

describe("member logins on the gym PC (U18)", () => {
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let server: Server;
  let baseUrl: string;
  let staff: Record<string, string>;
  let ana: number;
  let ben: number;

  const register = (name: string, onlineBackup: boolean) =>
    registerMember(
      gym,
      localOnly,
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
      new Date(),
    ).id;

  beforeEach(async () => {
    // The day before the visits below, so the clock guard (KTD7) takes them in order
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T00:00:00.000Z"));
    ({ db: gym, localOnlyDb: localOnly } = openTestDatabase());
    gym.$client.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    ana = register("Ana Cruz", true);
    // Ben declined the online backup, so he can't have an online login (R8)
    ben = register("Ben Reyes", false);
    server = createApp({
      clientDir: "no-client",
      setupSecretFile: "no-secret",
      db: gym,
      localOnlyDb: localOnly,
      photosDir: "no-photos",
      dataDir: "no-data",
      certFile: "no-cert",
      updateCopiesDir: "no-copies",
    }).listen(0);
    await new Promise((done) => server.once("listening", done));
    // The desk device comes from 127.0.0.1; otherAddress below is a second device, from ::1
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const session = startSession(gym, 2, new Date());
    staff = { Cookie: `__Host-jeyos-session=${session.token}`, "X-CSRF-Token": session.csrfToken };
  });

  afterEach(async () => {
    vi.useRealTimers();
    await new Promise((done) => server.close(done));
    gym.$client.close();
    localOnly.$client.close();
  });

  function call(path: string, body: unknown, headers: Record<string, string> = {}) {
    return fetch(`${baseUrl}/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  }

  const otherAddress = () => `http://[::1]:${(server.address() as AddressInfo).port}`;

  async function codeFor(memberId: number): Promise<string> {
    const response = await call("/member-login/codes", { memberId }, staff);
    expect(response.status).toBe(201);
    return ((await response.json()) as { code: string }).code;
  }

  // The member types on the desk device, where staff are signed in
  const setPassword = (memberId: number, code: string, password = PASSWORD) =>
    call("/member-login/password", { memberId, code, password }, staff);

  const published = () => {
    const copy = new Database(buildPublishedCopy(gym, new Date()), { readonly: true });
    const login = copy
      .prepare<[number], PublishedLogin>("SELECT * FROM member_logins WHERE member_id = ?")
      .get(ana);
    copy.close();
    return login;
  };

  it("sets a password with a desk code once, and refuses the same code again", async () => {
    const code = await codeFor(ana);

    expect((await setPassword(ana, code)).status).toBe(204);
    const again = await setPassword(ana, code, "another long password");

    expect(again.status).toBe(401);
    expect(await again.json()).toMatchObject({ error: "wrong_member_code" });
  });

  it("refuses an expired code, another member's code, and a wrong one five times, then waits", async () => {
    const code = await codeFor(ana);
    const bensTry = await setPassword(ben, code);
    expect(await bensTry.json()).toMatchObject({ error: "wrong_member_code" });

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + (ACCESS_CODE_MINUTES + 1) * 60_000);
    const late = await setPassword(ana, code);
    expect(late.status).toBe(401);
    expect(await late.json()).toMatchObject({ error: "member_code_expired" });

    for (let n = 0; n < 4; n += 1) {
      expect((await setPassword(ana, "WRONG-CODE")).status).toBe(401);
    }
    // The sixth try in 15 minutes is refused before the code is even checked (KTD5)
    const limited = await setPassword(ana, code);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("checks the code before the slow password hash, so a wrong code costs the gym PC nothing", async () => {
    vi.mocked(hashPassword).mockClear();

    expect((await setPassword(ana, "WRONG-CODE")).status).toBe(401);
    expect(hashPassword).not.toHaveBeenCalled();

    expect((await setPassword(ana, await codeFor(ana))).status).toBe(204);
    expect(hashPassword).toHaveBeenCalledTimes(1);
  });

  it("refuses one device's wrong codes spread over many member numbers after ten", async () => {
    for (let memberId = 100; memberId < 110; memberId += 1) {
      expect((await setPassword(memberId, "WRONG-CODE")).status).toBe(401);
    }
    // Each number had only one try, but this device has had ten
    const code = await codeFor(ana);
    const limited = await setPassword(ana, code);
    expect(limited.status).toBe(429);

    // Another device at the gym isn't held up: there is no gym-wide limit to fill
    const otherDevice = await fetch(`${otherAddress()}/api/member-login/password`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...staff },
      body: JSON.stringify({ memberId: ana, code, password: PASSWORD }),
    });
    expect(otherDevice.status).toBe(204);
  });

  it("doesn't count a right code, and doesn't give a guessing device its tries back", async () => {
    for (let memberId = 100; memberId < 109; memberId += 1) {
      expect((await setPassword(memberId, "WRONG-CODE")).status).toBe(401);
    }
    // Nine wrong; a right code goes through and leaves the nine counted
    expect((await setPassword(ana, await codeFor(ana))).status).toBe(204);
    expect((await setPassword(109, "WRONG-CODE")).status).toBe(401);

    expect((await setPassword(110, "WRONG-CODE")).status).toBe(429);
  });

  it("gives no code to a member who declined the online backup, and says why (R8)", async () => {
    const response = await call("/member-login/codes", { memberId: ben }, staff);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: "no_online_backup" });
    expect((await call("/member-login/codes", { memberId: 999 }, staff)).status).toBe(404);
  });

  it("refuses the password if the member withdrew the online backup after getting the code", async () => {
    const code = await codeFor(ana);
    changeConsents(
      gym,
      localOnly,
      mkdtempSync(join(tmpdir(), "jeyos-photos-")),
      ana,
      { consentTextVersion: CONSENT_TEXT.version, onlineBackup: false, reminders: false },
      OWNER,
      new Date(),
    );

    const response = await setPassword(ana, code);

    expect(response.status).toBe(409);
    expect(published()).toBeUndefined();
  });

  it("gives the member no session on the gym PC: their password signs in to nothing here (KTD3)", async () => {
    const set = await setPassword(ana, await codeFor(ana));
    expect(set.headers.getSetCookie()).toEqual([]);

    // Neither the member number nor the name is a gym PC sign-in name
    for (const signInName of [String(ana), "Ana Cruz"]) {
      const response = await call("/auth/sign-in", { signInName, password: PASSWORD });
      expect(response.status).toBe(401);
      expect(response.headers.getSetCookie()).toEqual([]);
    }
  });

  it("publishes a password set at the desk, which the hosted service checks and opens the code with", async () => {
    await setPassword(ana, await codeFor(ana));

    const login = published()!;
    expect(await verifyPassword(PASSWORD, login.password_hash, login.password_hash_method)).toBe(
      true,
    );
    expect(await unwrap(login, PASSWORD, ana)).toBe(findMember(gym, localOnly, ana)!.code);
  });

  it("publishes a code nobody can read without the member's password, not even with the hash", async () => {
    await setPassword(ana, await codeFor(ana));
    const bytes = buildPublishedCopy(gym, new Date());
    const login = published()!;

    // The code isn't in the file in any readable form
    const code = findMember(gym, localOnly, ana)!.code;
    expect(bytes.includes(code)).toBe(false);
    expect(bytes.includes(code.toLowerCase())).toBe(false);
    // Neither a wrong password, the stored hash, nor another member's number opens it
    await expect(unwrap(login, "a wrong long password", ana)).rejects.toThrow();
    await expect(unwrap(login, login.password_hash, ana)).rejects.toThrow();
    await expect(unwrap(login, PASSWORD, ben)).rejects.toThrow();
    // And the key itself never leaves the gym PC
    expect(
      bytes.includes(
        gym.$client.prepare("SELECT wrap_key FROM member_logins").pluck().get() as string,
      ),
    ).toBe(false);
  });

  it("re-wraps the code at the next publish after a desk reset, and the old password stops opening it", async () => {
    await setPassword(ana, await codeFor(ana));
    const before = published()!;

    // Forgotten password: a new desk code and a new password (U18 step 7)
    await setPassword(ana, await codeFor(ana), "a brand new long password");
    const after = published()!;

    expect(after.wrapped_code).not.toBe(before.wrapped_code);
    await expect(unwrap(after, PASSWORD, ana)).rejects.toThrow();
    expect(await unwrap(after, "a brand new long password", ana)).toBe(
      findMember(gym, localOnly, ana)!.code,
    );
  });

  it("locks the same code the same way at every publish, and a replaced card's new code at the next", async () => {
    await setPassword(ana, await codeFor(ana));
    const first = published()!;
    expect(published()!.wrapped_code).toBe(first.wrapped_code);

    replaceCode(gym, ana, OWNER, new Date());
    const replaced = published()!;

    expect(replaced.wrapped_code).not.toBe(first.wrapped_code);
    expect(await unwrap(replaced, PASSWORD, ana)).toBe(findMember(gym, localOnly, ana)!.code);
  });

  it("publishes visits and coaching sessions only for members with an online login (R43)", async () => {
    carryOverExpiry(gym, ana, "2027-12-31", OWNER, new Date());
    carryOverExpiry(gym, ben, "2027-12-31", OWNER, new Date());
    checkInAtDesk(gym, ana, normalEntry(OWNER, new Date("2026-12-07T01:00:00.000Z")));
    checkInAtDesk(gym, ben, normalEntry(OWNER, new Date("2026-12-07T02:00:00.000Z")));
    const { id: coaching } = addProduct(gym, {
      name: "Coaching session",
      kind: "menu",
      price: "300",
      lowStockLevel: null,
      takesAddOns: false,
      needsMember: true,
    });
    recordSale(gym, normalEntry(OWNER, new Date("2026-12-07T03:00:00.000Z")), {
      method: "cash",
      referenceNumber: null,
      lines: [{ productId: coaching, quantity: 2, addOnIds: [], memberId: ana }],
    });
    await setPassword(ana, await codeFor(ana));

    const copy = new Database(buildPublishedCopy(gym, new Date()), { readonly: true });
    expect(copy.prepare("SELECT * FROM visits").all()).toEqual([
      { member_id: ana, checked_in_at: "2026-12-07T01:00:00.000Z" },
    ]);
    expect(copy.prepare("SELECT * FROM coaching_sessions").all()).toEqual([
      { member_id: ana, manila_date: "2026-12-07", name: "Coaching session", quantity: 2 },
    ]);
    copy.close();
  });

  it("leaves the login out once the member withdraws the backup, and deletes it on erasure", async () => {
    await setPassword(ana, await codeFor(ana));
    const photosDir = mkdtempSync(join(tmpdir(), "jeyos-photos-"));
    const answers = (onlineBackup: boolean) => ({
      consentTextVersion: CONSENT_TEXT.version,
      onlineBackup,
      reminders: false,
    });

    changeConsents(gym, localOnly, photosDir, ana, answers(false), OWNER, new Date());
    expect(published()).toBeUndefined();
    // Saying yes again brings the same login back with the next copy
    changeConsents(gym, localOnly, photosDir, ana, answers(true), OWNER, new Date());
    expect(published()).toBeDefined();

    await codeFor(ana);
    eraseMember(gym, localOnly, photosDir, ana, "Asked to be forgotten", OWNER, new Date());
    rmSync(photosDir, { recursive: true, force: true });

    expect(published()).toBeUndefined();
    expect(gym.$client.prepare("SELECT count(*) FROM member_logins").pluck().get()).toBe(0);
    expect(gym.$client.prepare("SELECT count(*) FROM one_time_codes").pluck().get()).toBe(0);
  });
});
