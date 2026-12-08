// Published copies for the online tests, built the way the gym PC's publish job builds them
// (packages/server/src/backup/publish.ts), from the same tables. Tests only; the service never
// imports this.
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { PUBLISHED_OBJECT_KEY, PUBLISHED_SCHEMA_VERSION, PUBLISHED_TABLES } from "@jeyos/domain";
import bcrypt from "bcryptjs";
import Database from "better-sqlite3";

export const OWNER_PASSWORD = "correct horse battery";
// A low bcrypt cost keeps the tests fast; the gym PC uses 12 or argon2id
export const OWNER_HASH = bcrypt.hashSync(OWNER_PASSWORD, 4);

/** The gym PC's signing key pair, made fresh for each test. */
export function testKeys() {
  return generateKeyPairSync("ed25519");
}

/** What a test copy holds; anything left out gets a plain default. */
export interface TestCopy {
  heartbeatAt?: string;
  ownerHash?: string;
  sessionIdleMinutes?: number;
  schemaVersion?: number;
  membershipIncomeCentavos?: number;
  products?: { name: string; stockCount: number; warning: string | null }[];
  // name null: a member who declined the online backup
  expiring?: { id: number; name: string | null; expiresOn: string }[];
}

/** The copy's database bytes. */
export function buildCopy(values: TestCopy = {}): Buffer {
  const db = new Database(":memory:");
  db.exec(PUBLISHED_TABLES);
  db.pragma(`user_version = ${values.schemaVersion ?? PUBLISHED_SCHEMA_VERSION}`);
  db.prepare("INSERT INTO copy_info VALUES (1, ?, '2026-12-07', ?)").run(
    values.heartbeatAt ?? "2026-12-07T08:10:00.000Z",
    values.sessionIdleMinutes ?? 30,
  );
  db.prepare("INSERT INTO owner_account VALUES (1, 'jeyo', 'Jeyo', ?, 'bcrypt')").run(
    values.ownerHash ?? OWNER_HASH,
  );
  const membership = values.membershipIncomeCentavos ?? 0;
  db.prepare("INSERT INTO today_totals VALUES (1, 18000, ?, ?, ?, 8000, 10000, 12, 10, 2)").run(
    membership,
    18000 + membership,
    membership,
  );
  db.prepare("INSERT INTO today_sales VALUES (1, 'Energy drink', 1, 10000)").run();
  for (const [index, product] of (values.products ?? []).entries()) {
    db.prepare("INSERT INTO stock VALUES (?, ?, ?, 5, ?)").run(
      index + 1,
      product.name,
      product.stockCount,
      product.warning,
    );
  }
  for (const member of values.expiring ?? []) {
    db.prepare("INSERT INTO members VALUES (?, ?, NULL, NULL, ?)").run(
      member.id,
      member.name,
      member.expiresOn,
    );
    db.prepare("INSERT INTO expiring_soon VALUES (?, ?)").run(member.id, member.expiresOn);
  }
  const bytes = db.serialize();
  db.close();
  return bytes;
}

/** Signs bytes as the gym PC does and puts them where the folder store finds them. */
export function putCopy(
  storeFolder: string,
  bytes: Uint8Array,
  privateKey: ReturnType<typeof testKeys>["privateKey"],
): void {
  const file = join(storeFolder, PUBLISHED_OBJECT_KEY);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat([sign(null, bytes, privateKey), bytes]));
}
