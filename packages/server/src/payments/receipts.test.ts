// Test pictures are drawn with sharp, not stored as files: CI refuses image files outside
// e2e/fixtures (as in members/photos.test.ts)
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { pesosToCentavos } from "@jeyos/shared";
import type Database from "better-sqlite3";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GymDatabase } from "../db/client.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { preparePhoto } from "../members/photos.ts";
import { normalEntry } from "./entry-context.ts";
import { recordPayment, voidPayment } from "./payments.service.ts";
import type { NewPayment } from "./payments.service.ts";
import { RECEIPT_SIDE, receiptsFolder, saveReceipt } from "./receipts.ts";

// 10:00 AM on November 24 in Manila
const NOW = new Date("2026-11-24T02:00:00.000Z");
const STAFF = { accountId: 2, role: "staff", displayName: "Lee" } as const;

const GCASH: NewPayment = {
  kind: "day_pass",
  amountCentavos: pesosToCentavos("80"),
  method: "gcash",
  referenceNumber: "1023 456 789",
};

// A phone screenshot: tall, with the phone's details in it
const screenshot = () =>
  sharp({ create: { width: 1080, height: 2400, channels: 3, background: "#ffffff" } })
    .jpeg()
    .withExif({ IFD0: { Make: "TestPhone" } })
    .toBuffer();

describe("saveReceipt", () => {
  let sqlite: Database.Database;
  let gym: GymDatabase;
  let photosDir: string;

  beforeEach(() => {
    ({ sqlite, db: gym } = openTestDatabase());
    sqlite.exec(
      "INSERT INTO accounts (id, display_name, sign_in_name, role, password_hash, password_hash_method) VALUES (2, 'Lee', 'lee', 'staff', 'hash', 'argon2id')",
    );
    photosDir = mkdtempSync(join(tmpdir(), "receipts-"));
  });

  afterEach(() => {
    sqlite.close();
    rmSync(photosDir, { recursive: true, force: true });
  });

  const record = (payment: NewPayment) =>
    gym.transaction(() => recordPayment(gym, normalEntry(STAFF, NOW), payment));
  const receiptOf = (id: number) =>
    (
      sqlite.prepare("SELECT receipt_file_name AS f FROM payments WHERE id = ?").get(id) as {
        f: string | null;
      }
    ).f;
  const auditRows = () =>
    sqlite.prepare("SELECT action, before_json, after_json FROM audit_log").all();

  it("saves a GCash receipt readable at 1600 pixels, with no phone details, and no audit row", async () => {
    const id = record(GCASH);
    const jpeg = (await preparePhoto(await screenshot(), RECEIPT_SIDE))!;

    expect(saveReceipt(gym, photosDir, id, jpeg, STAFF)).toBe("saved");

    const fileName = receiptOf(id)!;
    expect(fileName).toMatch(new RegExp(`^${String(id)}-[0-9a-f]{32}\\.jpg$`));
    const saved = await sharp(join(receiptsFolder(photosDir), fileName)).metadata();
    expect(saved).toMatchObject({ format: "jpeg", width: 720, height: 1600 });
    expect(saved.exif).toBeUndefined();
    expect(auditRows()).toEqual([]);
  });

  it("replaces a receipt with a correct audit row and deletes the old file", async () => {
    const id = record(GCASH);
    const jpeg = (await preparePhoto(await screenshot(), RECEIPT_SIDE))!;
    saveReceipt(gym, photosDir, id, jpeg, STAFF);
    const first = receiptOf(id)!;

    expect(saveReceipt(gym, photosDir, id, jpeg, STAFF)).toBe("saved");

    const second = receiptOf(id)!;
    expect(readdirSync(receiptsFolder(photosDir))).toEqual([second]);
    expect(auditRows()).toEqual([
      {
        action: "correct",
        before_json: JSON.stringify({ receiptFileName: first }),
        after_json: JSON.stringify({ receiptFileName: second }),
      },
    ]);
  });

  it("refuses a cash payment, a voided payment, and a missing one, saving no file", () => {
    const cash = record({ ...GCASH, method: "cash", referenceNumber: null });
    const voided = record({ ...GCASH, referenceNumber: "555" });
    gym.transaction(() => voidPayment(gym, voided, STAFF, "Mistyped"));
    const jpeg = Buffer.from("not used");

    expect(saveReceipt(gym, photosDir, cash, jpeg, STAFF)).toBe("not_e_wallet");
    expect(saveReceipt(gym, photosDir, voided, jpeg, STAFF)).toBe("payment_voided");
    expect(saveReceipt(gym, photosDir, 999, jpeg, STAFF)).toBe("payment_not_found");
    expect(existsSync(receiptsFolder(photosDir))).toBe(false);
  });

  it("keeps the old receipt and leaves no new file when saving fails", async () => {
    const id = record(GCASH);
    const jpeg = (await preparePhoto(await screenshot(), RECEIPT_SIDE))!;
    saveReceipt(gym, photosDir, id, jpeg, STAFF);
    const first = receiptOf(id)!;
    // An account that doesn't exist makes the audit row's foreign key fail, inside the transaction
    const nobody = { accountId: 99, displayName: "Nobody" };

    expect(() => saveReceipt(gym, photosDir, id, jpeg, nobody)).toThrow();

    expect(receiptOf(id)).toBe(first);
    expect(readdirSync(receiptsFolder(photosDir))).toEqual([first]);
  });
});
