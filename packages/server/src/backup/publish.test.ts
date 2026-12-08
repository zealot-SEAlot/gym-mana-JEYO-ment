import { createPublicKey, verify } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PUBLISHED_OBJECT_KEY, PUBLISHED_SCHEMA_VERSION, SIGNATURE_BYTES } from "@jeyos/domain";
import { CONSENT_TEXT, registerMemberSchema } from "@jeyos/shared";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GymDatabase, LocalOnlyDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { eraseMember } from "../members/erasure.ts";
import { changeConsents } from "../members/member-edits.ts";
import { listMembers, registerMember } from "../members/members.service.ts";
import { carryOverExpiry, renewMember } from "../membership/ledger.ts";
import { normalEntry } from "../payments/entry-context.ts";
import { addPlan } from "../plans/plans.service.ts";
import { addProduct } from "../sales/products.service.ts";
import { recordSale } from "../sales/sales.service.ts";
import { recordRestock } from "../stock/restock.service.ts";
import { folderStore } from "./object-store.ts";
import { buildPublishedCopy, loadSigningKey, publicKeyFile, publish } from "./publish.ts";

const OWNER = { accountId: 1, role: "owner", displayName: "Jeyo" } as const;
const manila = (dayAndTime: string) => new Date(`${dayAndTime}+08:00`);
const DAY = "2026-12-07";
const CASH = { method: "cash", referenceNumber: null } as const;

describe("the publish job (U17)", () => {
  let gym: GymDatabase;
  let localOnly: LocalOnlyDatabase;
  let folder: string;
  let ana: number;
  let ben: number;

  const register = (
    name: string,
    phone: string,
    onlineBackup: boolean,
    reminders = false,
    at = manila("2026-11-01T08:00:00"),
  ) =>
    registerMember(
      gym,
      localOnly,
      registerMemberSchema.parse({
        name,
        phone,
        email: "",
        consentTextVersion: CONSENT_TEXT.version,
        storeOnGymPc: true,
        onlineBackup,
        reminders,
      }),
      OWNER,
      at,
    ).id;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(manila(`${DAY}T08:00:00`));
    ({ db: gym, localOnlyDb: localOnly } = openTestDatabase());
    gym.$client.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'staff-hash', 'bcrypt')",
    );
    folder = mkdtempSync(join(tmpdir(), "jeyos-publish-"));
    ana = register("Ana Cruz", "09171234567", true);
    // Ben declined the online backup, so his details live in the local-only file (KTD13)
    ben = register("Ben Reyes", "09998887777", false);
    addPlan(gym, { name: "Monthly", price: "800", length: 1, lengthUnit: "month" });
    // Ana expires in three days, so she is expiring soon (R12); Ben in a month
    carryOverExpiry(gym, ana, "2026-12-10", OWNER, manila(`${DAY}T08:00:00`));
    carryOverExpiry(gym, ben, "2027-01-07", OWNER, manila(`${DAY}T08:00:00`));
  });

  afterEach(() => {
    gym.$client.close();
    localOnly.$client.close();
    rmSync(folder, { recursive: true, force: true });
    vi.useRealTimers();
  });

  const open = (bytes: Buffer) => new Database(bytes, { readonly: true });

  it("publishes no staff, session, device, code, audit, or payment detail table, and the gym PC's expiries", () => {
    const copy = open(buildPublishedCopy(gym, manila(`${DAY}T16:10:00`)));

    const tables = copy
      .prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .pluck()
      .all();
    // Exactly these: a new table must be added here on purpose, after checking what it exposes
    expect(tables).toEqual([
      "coaching_sessions",
      "copy_info",
      "expiring_soon",
      "member_logins",
      "members",
      "owner_account",
      "stock",
      "today_sales",
      "today_totals",
      "visits",
    ]);
    expect(copy.pragma("user_version", { simple: true })).toBe(PUBLISHED_SCHEMA_VERSION);
    // Only the owner's account, never a staff one
    expect(copy.prepare("SELECT sign_in_name, password_hash FROM owner_account").all()).toEqual([
      { sign_in_name: "jeyo", password_hash: "hash" },
    ]);
    // Each member's expiry is the gym PC's own replay (KTD8)
    const replayed = listMembers(gym, localOnly, DAY).map(({ id, expiresOn }) => ({
      id,
      expires_on: expiresOn,
    }));
    expect(copy.prepare("SELECT id, expires_on FROM members ORDER BY id").all()).toEqual(
      replayed.sort((a, b) => a.id - b.id),
    );
    expect(copy.prepare("SELECT member_id, expires_on FROM expiring_soon").all()).toEqual([
      { member_id: ana, expires_on: "2026-12-10" },
    ]);
    copy.close();
  });

  it("publishes a member who declined the online backup without name, contact details, photo, or password hash (R8)", () => {
    const bytes = buildPublishedCopy(gym, manila(`${DAY}T16:10:00`));
    const copy = open(bytes);

    expect(copy.prepare("SELECT * FROM members WHERE id = ?").get(ben)).toEqual({
      id: ben,
      name: null,
      phone: null,
      email: null,
      expires_on: "2027-01-07",
      reminders: 0,
    });
    expect(copy.prepare("SELECT name, phone FROM members WHERE id = ?").get(ana)).toEqual({
      name: "Ana Cruz",
      phone: "09171234567",
    });
    // No column anywhere could hold a photo, and passwords are only the owner's and online logins'
    const columns = copy
      .prepare<[], { table: string; column: string }>(
        "SELECT m.name AS 'table', p.name AS 'column' FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table'",
      )
      .all();
    expect(
      columns
        .filter(({ column }) => /photo|password/.test(column))
        .map(({ table }) => table)
        .sort(),
    ).toEqual(["member_logins", "member_logins", "owner_account", "owner_account"]);
    expect(copy.prepare("SELECT count(*) FROM owner_account").pluck().get()).toBe(1);
    // And Ben's details are nowhere in the file's bytes
    expect(bytes.includes("Ben Reyes")).toBe(false);
    expect(bytes.includes("09998887777")).toBe(false);
    copy.close();
  });

  it("publishes each member's newest answer to expiry reminders (R8, U19)", () => {
    const cora = register("Cora Lim", "09170000001", true, true, manila(`${DAY}T08:30:00`));
    const reminders = () => {
      const copy = open(buildPublishedCopy(gym, manila(`${DAY}T16:10:00`)));
      const rows = copy.prepare("SELECT id, reminders FROM members ORDER BY id").all();
      copy.close();
      return rows;
    };
    expect(reminders()).toEqual([
      { id: ana, reminders: 0 },
      { id: ben, reminders: 0 },
      { id: cora, reminders: 1 },
    ]);

    // Cora withdraws the online backup, which takes the reminders with it
    const photosDir = mkdtempSync(join(tmpdir(), "jeyos-photos-"));
    changeConsents(
      gym,
      localOnly,
      photosDir,
      cora,
      { consentTextVersion: CONSENT_TEXT.version, onlineBackup: false, reminders: false },
      OWNER,
      manila(`${DAY}T09:00:00`),
    );
    rmSync(photosDir, { recursive: true, force: true });
    expect(reminders()).toContainEqual({ id: cora, reminders: 0 });
  });

  it("leaves an erased member out of the next copy (R62, U8)", () => {
    const photosDir = mkdtempSync(join(tmpdir(), "jeyos-photos-"));
    eraseMember(gym, localOnly, photosDir, ana, "Asked to be forgotten", OWNER, new Date());
    rmSync(photosDir, { recursive: true, force: true });

    const bytes = buildPublishedCopy(gym, manila(`${DAY}T16:10:00`));
    const copy = open(bytes);

    expect(copy.prepare("SELECT id FROM members").pluck().all()).toEqual([ben]);
    expect(copy.prepare("SELECT count(*) FROM expiring_soon").pluck().get()).toBe(0);
    expect(bytes.includes("Ana Cruz")).toBe(false);
    copy.close();
  });

  it("publishes the day's totals, sales, and stock from the daily report (R35)", () => {
    const { id: drink } = addProduct(gym, {
      name: "Energy drink",
      kind: "sealed",
      price: "100",
      lowStockLevel: 5,
      takesAddOns: false,
      needsMember: false,
    });
    recordRestock(gym, normalEntry(OWNER, manila(`${DAY}T09:00:00`)), {
      productId: drink,
      quantity: 6,
      amountPaid: null,
    });
    recordSale(gym, normalEntry(OWNER, manila(`${DAY}T10:00:00`)), {
      ...CASH,
      lines: [{ productId: drink, quantity: 2, addOnIds: [], memberId: null }],
    });

    const copy = open(buildPublishedCopy(gym, manila(`${DAY}T16:10:00`)));

    expect(copy.prepare("SELECT * FROM today_totals").get()).toMatchObject({
      cash_centavos: 20000,
      total_centavos: 20000,
      sales_income_centavos: 20000,
      membership_income_centavos: 0,
    });
    expect(copy.prepare("SELECT name, quantity, total_centavos FROM today_sales").all()).toEqual([
      { name: "Energy drink", quantity: 2, total_centavos: 20000 },
    ]);
    expect(copy.prepare("SELECT name, stock_count, warning FROM stock").all()).toEqual([
      { name: "Energy drink", stock_count: 4, warning: "low_stock" },
    ]);
    copy.close();
  });

  it("signs and uploads each copy, and a copy keeps its own heartbeat until the next one (AE9)", async () => {
    const keyFile = join(folder, "publish-signing-key.pem");
    const privateKey = loadSigningKey(keyFile);
    const store = folderStore(join(folder, "bucket"));
    const uploaded = () => {
      const signed = readFileSync(join(folder, "bucket", PUBLISHED_OBJECT_KEY));
      const bytes = signed.subarray(SIGNATURE_BYTES);
      return { signed, bytes, copy: open(bytes) };
    };

    // The internet goes down after the 4:10 PM publish
    await publish(gym, store, privateKey, manila(`${DAY}T16:10:00`));
    renewMember(gym, normalEntry(OWNER, manila(`${DAY}T18:00:00`)), {
      memberId: ana,
      planId: 1,
      ...CASH,
    });

    const at410 = uploaded();
    // The hosted service checks the signature with the public key from the text file
    const publicKey = createPublicKey({
      key: Buffer.from(readFileSync(publicKeyFile(keyFile), "utf8").trim(), "base64"),
      format: "der",
      type: "spki",
    });
    const signature = at410.signed.subarray(0, SIGNATURE_BYTES);
    expect(verify(null, at410.bytes, publicKey, signature)).toBe(true);
    expect(at410.copy.prepare("SELECT heartbeat_at FROM copy_info").pluck().get()).toBe(
      "2026-12-07T08:10:00.000Z",
    );
    // The 6:00 PM renewal isn't in it
    expect(
      at410.copy.prepare("SELECT membership_income_centavos FROM today_totals").pluck().get(),
    ).toBe(0);
    at410.copy.close();

    // Back online: the next publish carries the renewal and the new heartbeat
    await publish(gym, store, loadSigningKey(keyFile), manila(`${DAY}T18:05:00`));
    const at605 = uploaded();
    expect(at605.copy.prepare("SELECT heartbeat_at FROM copy_info").pluck().get()).toBe(
      "2026-12-07T10:05:00.000Z",
    );
    expect(
      at605.copy.prepare("SELECT membership_income_centavos FROM today_totals").pluck().get(),
    ).toBe(80000);
    at605.copy.close();
    // The second load reused the key the first one made, so the public key never changed
    expect(verify(null, at605.bytes, publicKey, at605.signed.subarray(0, SIGNATURE_BYTES))).toBe(
      true,
    );
  });
});
