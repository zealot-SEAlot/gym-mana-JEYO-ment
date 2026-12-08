// Published copies for the online tests, built the way the gym PC's publish job builds them
// (packages/server/src/backup/publish.ts), from the same tables. Tests only; the service never
// imports this.
import { createCipheriv, createHmac, generateKeyPairSync, scryptSync, sign } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  DOOR_CODE_WRAP,
  PUBLISHED_OBJECT_KEY,
  PUBLISHED_SCHEMA_VERSION,
  PUBLISHED_TABLES,
} from "@jeyos/domain";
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
  // Members with an online login (U18), each with their door code locked as the gym PC locks it
  logins?: TestLogin[];
  // Other members, for the expiry reminders (U19)
  members?: TestMember[];
}

export interface TestMember {
  id: number;
  email?: string | null;
  phone?: string | null;
  expiresOn: string | null;
  reminders?: boolean;
}

export interface TestLogin {
  id: number;
  name: string;
  password: string;
  code: string;
  expiresOn?: string;
  visits?: string[];
  coaching?: { manilaDate: string; name: string; quantity: number }[];
  // Stands in for a locked code that doesn't match the password
  wrappedCode?: string;
}

// The same password always gets the same hash, so a session survives a new copy of the same login
const hashes = new Map<string, string>();
function hashOf(password: string): string {
  const hash = hashes.get(password) ?? bcrypt.hashSync(password, 4);
  hashes.set(password, hash);
  return hash;
}

/** The door code locked the way the gym PC's wrapDoorCode locks it (DOOR_CODE_WRAP). */
export function wrap(code: string, memberId: number, password: string, salt: Buffer): string {
  const { keyBytes, nonceBytes } = DOOR_CODE_WRAP;
  const key = scryptSync(password, salt, 2 * keyBytes, DOOR_CODE_WRAP.scrypt);
  const nonce = createHmac("sha256", key.subarray(keyBytes))
    .update(code)
    .digest()
    .subarray(0, nonceBytes);
  const cipher = createCipheriv("aes-256-gcm", key.subarray(0, keyBytes), nonce);
  cipher.setAAD(Buffer.from(String(memberId)));
  const locked = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), locked]).toString("base64");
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
  for (const member of values.logins ?? []) {
    db.prepare("INSERT INTO members VALUES (?, ?, NULL, NULL, ?, 0)").run(
      member.id,
      member.name,
      member.expiresOn ?? null,
    );
    const salt = Buffer.alloc(DOOR_CODE_WRAP.saltBytes, member.id);
    db.prepare("INSERT INTO member_logins VALUES (?, ?, 'bcrypt', ?, ?)").run(
      member.id,
      hashOf(member.password),
      salt.toString("base64"),
      member.wrappedCode ?? wrap(member.code, member.id, member.password, salt),
    );
    for (const at of member.visits ?? []) {
      db.prepare("INSERT INTO visits VALUES (?, ?)").run(member.id, at);
    }
    for (const session of member.coaching ?? []) {
      db.prepare("INSERT INTO coaching_sessions VALUES (?, ?, ?, ?)").run(
        member.id,
        session.manilaDate,
        session.name,
        session.quantity,
      );
    }
  }
  for (const member of values.expiring ?? []) {
    db.prepare("INSERT INTO members VALUES (?, ?, NULL, NULL, ?, 0)").run(
      member.id,
      member.name,
      member.expiresOn,
    );
    db.prepare("INSERT INTO expiring_soon VALUES (?, ?)").run(member.id, member.expiresOn);
  }
  for (const member of values.members ?? []) {
    db.prepare("INSERT INTO members VALUES (?, 'A member', ?, ?, ?, ?)").run(
      member.id,
      member.phone ?? null,
      member.email ?? null,
      member.expiresOn,
      member.reminders === false ? 0 : 1,
    );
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
