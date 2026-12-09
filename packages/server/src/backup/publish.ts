// The publish job (KTD13, U17 step 1): every five minutes the gym PC builds the published copy
// from scratch, signs it, and uploads it under the publish prefix, where the hosted service picks
// it up for the owner's view from home (R35, R36). Built from scratch each time, so a member
// erased since the last copy is simply missing from the next one (U8).
//
// It reads only the gym database, never the local-only file, so the names and contact details of
// members who declined the online backup can't reach it even by mistake (R8).
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import type { KeyObject } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  accounts,
  checkIns,
  coachingSessionsOf,
  consents,
  dailyReport,
  expiryDate,
  ledgersOf,
  memberDetails,
  memberLogins,
  members,
  PUBLISHED_OBJECT_KEY,
  PUBLISHED_SCHEMA_VERSION,
  PUBLISHED_TABLES,
  stockOn,
} from "@jeyos/domain";
import { manilaDate, stockWarning } from "@jeyos/shared";
import Database from "better-sqlite3";
import { and, asc, eq } from "drizzle-orm";

import { sessionIdleMinutes } from "../auth/sessions.ts";
import type { GymDatabase } from "../db/client.ts";
import { wrapDoorCode } from "../members/member-login.ts";
import { closingTime } from "../reports/reports.service.ts";
import { readSetting } from "../settings/settings.ts";
import type { ObjectStore } from "./object-store.ts";

/**
 * The gym PC's signing key, made the first time it is needed (KTD13). The private key stays in
 * the data folder. The public key goes next to it as one line of text, which the team copies into
 * the hosted service's secret settings as JEYOS_PUBLISH_PUBLIC_KEY (ops/ONLINE-SETUP.md). A stolen
 * bucket key alone then can't plant a copy, since it can't sign one.
 */
export function loadSigningKey(keyFile: string): KeyObject {
  if (!existsSync(keyFile)) {
    const { privateKey } = generateKeyPairSync("ed25519");
    // wx: never overwrite a key that appeared meanwhile. 0o600 keeps it to the service account
    writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }), {
      flag: "wx",
      mode: 0o600,
    });
  }
  const privateKey = createPrivateKey(readFileSync(keyFile));
  writeFileSync(publicKeyFile(keyFile), `${publicKeyText(privateKey)}\n`);
  return privateKey;
}

/** The file the public key is written to, next to the private key. */
export function publicKeyFile(keyFile: string): string {
  return join(dirname(keyFile), "publish-public-key.txt");
}

/** The public half as one line of base64, the form the hosted service reads. */
export function publicKeyText(privateKey: KeyObject): string {
  return createPublicKey(privateKey).export({ type: "spki", format: "der" }).toString("base64");
}

// Each member's newest online-backup and reminders answers (R8). Oldest first, so the newest is
// the last set
function newestAnswers(
  gym: GymDatabase,
): Map<number, { onlineBackup: boolean; reminders: boolean }> {
  const answers = new Map<number, { onlineBackup: boolean; reminders: boolean }>();
  for (const { memberId, ...answer } of gym
    .select({
      memberId: consents.memberId,
      onlineBackup: consents.onlineBackup,
      reminders: consents.reminders,
    })
    .from(consents)
    .orderBy(asc(consents.id))
    .all()) {
    answers.set(memberId, answer);
  }
  return answers;
}

/**
 * Builds the published copy from the gym database as it is at `now`, and returns the database
 * file's bytes. Everything is read in one transaction, so the copy is one moment's picture.
 */
export function buildPublishedCopy(gym: GymDatabase, now: Date): Buffer {
  const copy = new Database(":memory:");
  try {
    copy.exec(PUBLISHED_TABLES);
    copy.pragma(`user_version = ${PUBLISHED_SCHEMA_VERSION}`);
    gym.transaction(() => {
      const today = manilaDate(now);
      // The heartbeat is the moment this job read the gym database: it says the gym PC was on
      // and the copy is current to then, which the owner's view shows as "last updated" (R36).
      // A copy that can't be uploaded is never seen, so the view keeps the last one that was
      copy
        .prepare("INSERT INTO copy_info VALUES (1, ?, ?, ?)")
        .run(now.toISOString(), today, readSetting(gym, sessionIdleMinutes));

      const owner = gym.select().from(accounts).where(eq(accounts.role, "owner")).get();
      if (owner !== undefined) {
        copy
          .prepare("INSERT INTO owner_account VALUES (1, ?, ?, ?, ?)")
          .run(owner.signInName, owner.displayName, owner.passwordHash, owner.passwordHashMethod);
      }

      // Erased members have no ledger (ledgersOf), so they never reach the copy (R62)
      const answers = newestAnswers(gym);
      const details = new Map(
        gym
          .select()
          .from(memberDetails)
          .all()
          .map((row) => [row.memberId, row]),
      );
      const addMember = copy.prepare("INSERT INTO members VALUES (?, ?, ?, ?, ?, ?)");
      for (const [id, ledger] of ledgersOf(gym, { asOf: today })) {
        // Only a member whose newest answer is yes, even if a row was left behind (U8)
        const answer = answers.get(id);
        const shown = answer?.onlineBackup === true ? details.get(id) : undefined;
        addMember.run(
          id,
          shown?.name ?? null,
          shown?.phone ?? null,
          shown?.email ?? null,
          expiryDate(ledger),
          // Reminders go out from the online copy, so they need the backup's yes too (R8, U19)
          shown !== undefined && answer?.reminders === true ? 1 : 0,
        );
      }

      const report = dailyReport(gym, today, readSetting(gym, closingTime));
      const { takings, income, checkInCounts } = report;
      copy
        .prepare("INSERT INTO today_totals VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(
          takings.cashCentavos,
          takings.eWalletCentavos,
          takings.totalCentavos,
          income.membershipCentavos,
          income.dayPassCentavos,
          income.salesCentavos,
          checkInCounts.total,
          checkInCounts.members,
          checkInCounts.walkIns,
        );
      const addSale = copy.prepare("INSERT INTO today_sales VALUES (?, ?, ?, ?)");
      for (const row of report.sales) {
        addSale.run(row.productId, row.name, row.quantity, row.totalCentavos);
      }
      const addStock = copy.prepare("INSERT INTO stock VALUES (?, ?, ?, ?, ?)");
      for (const item of stockOn(gym, today)) {
        addStock.run(
          item.productId,
          item.name,
          item.stockCount,
          item.lowStockLevel,
          stockWarning(item.stockCount, item.lowStockLevel),
        );
      }
      const addExpiring = copy.prepare("INSERT INTO expiring_soon VALUES (?, ?)");
      for (const row of report.expiringSoon) {
        addExpiring.run(row.memberId, row.expiresOn);
      }

      // Member logins (U18): only for a member whose newest answer keeps the online backup, like
      // their name (R8). Each door code is locked afresh with the member's own key, so a desk
      // password reset or a replaced card reaches the hosted service with this copy (KTD13)
      const addLogin = copy.prepare("INSERT INTO member_logins VALUES (?, ?, ?, ?, ?)");
      const addVisit = copy.prepare("INSERT INTO visits VALUES (?, ?)");
      const addCoaching = copy.prepare("INSERT INTO coaching_sessions VALUES (?, ?, ?, ?)");
      const logins = gym
        .select({ login: memberLogins, code: members.code })
        .from(memberLogins)
        .innerJoin(members, eq(members.id, memberLogins.memberId))
        .where(eq(members.erased, false))
        .all();
      for (const { login, code } of logins) {
        if (answers.get(login.memberId)?.onlineBackup !== true || code === null) {
          continue;
        }
        const wrapKey = Buffer.from(login.wrapKey, "base64");
        addLogin.run(
          login.memberId,
          login.passwordHash,
          login.passwordHashMethod,
          login.wrapSalt,
          wrapDoorCode(code, login.memberId, wrapKey),
        );
        // Their own visits and coaching sessions, for their own page only (R43)
        for (const visit of gym
          .select({ occurredAt: checkIns.occurredAt })
          .from(checkIns)
          .where(and(eq(checkIns.memberId, login.memberId), eq(checkIns.voided, false)))
          .orderBy(asc(checkIns.occurredAt))
          .all()) {
          addVisit.run(login.memberId, visit.occurredAt);
        }
        for (const session of coachingSessionsOf(gym, login.memberId)) {
          addCoaching.run(login.memberId, session.manilaDate, session.name, session.quantity);
        }
      }
    });
    return copy.serialize();
  } finally {
    copy.close();
  }
}

/** The signed file: the signature, then the database it signs (published-copy.ts). */
export function signCopy(bytes: Buffer, privateKey: KeyObject): Buffer {
  return Buffer.concat([sign(null, bytes, privateKey), bytes]);
}

/**
 * Builds, signs, and uploads one copy to the bucket's publish/ folder, or to a folder standing in
 * for it (object-store.ts). A failed upload throws, and the next run tries again.
 */
export async function publish(
  gym: GymDatabase,
  store: Pick<ObjectStore, "put">,
  privateKey: KeyObject,
  now: Date,
): Promise<void> {
  await store.put(PUBLISHED_OBJECT_KEY, signCopy(buildPublishedCopy(gym, now), privateKey));
}
