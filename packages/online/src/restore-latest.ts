// Fetching the newest published copy (KTD13, U17 step 2). The service downloads it into a private
// staging file, checks the gym PC's signature, the file's integrity, and its schema version, and
// only then swaps it in. A copy that fails any check is never served: the previous one keeps
// serving with a stale notice, so a bad or planted file can't replace good data.
import { createHash, createHmac, createPublicKey, verify } from "node:crypto";
import type { KeyObject } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PUBLISHED_OBJECT_KEY, PUBLISHED_SCHEMA_VERSION, SIGNATURE_BYTES } from "@jeyos/domain";
import { signedS3Request } from "@jeyos/shared";
import type { BucketSettings, SigningHashes } from "@jeyos/shared";
import Database from "better-sqlite3";

import { forgetErasedMembers } from "./reminders/send.ts";

/**
 * Where the service reads the published copy from: the bucket, with the host's key that can read
 * only the publish prefix (KTD13), or a folder for tests and local development. The service only
 * ever reads, so this is the one method it needs; the gym PC's store is in the server package.
 */
export interface ObjectStore {
  /** The object's bytes, or null when there is no such object yet. */
  get(key: string): Promise<Uint8Array | null>;
}

/** A folder standing in for the bucket. Each key is a file path under it. */
export function folderStore(folder: string): ObjectStore {
  return {
    get(key) {
      const file = join(folder, key);
      return Promise.resolve(existsSync(file) ? readFileSync(file) : null);
    },
  };
}

const nodeHashes: SigningHashes = {
  sha256Hex: (data) => createHash("sha256").update(data).digest("hex"),
  hmacSha256: (key, data) => createHmac("sha256", key).update(data).digest(),
};

/** The S3-compatible bucket, read with signed requests from @jeyos/shared and no extra package. */
export function s3Store(settings: BucketSettings): ObjectStore {
  return {
    async get(key) {
      const request = signedS3Request(settings, { method: "GET", key }, new Date(), nodeHashes);
      const response = await fetch(request.url, { headers: request.headers });
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`The bucket refused GET ${key}: ${String(response.status)}`);
      }
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

/** The gym PC's public key, from the one line of base64 the publish job wrote (publish.ts). */
export function publicKeyFrom(text: string): KeyObject {
  return createPublicKey({ key: Buffer.from(text.trim(), "base64"), format: "der", type: "spki" });
}

/** Why the newest file in the store wasn't swapped in. */
export type RestoreProblem =
  "unreachable" | "bad_signature" | "damaged" | "newer_schema" | "older_schema" | "not_newer";

/** The copy the views read, and why a newer one was refused, for the stale notice. */
export interface LiveCopy {
  /** Opened read-only, or null before the first good copy arrives */
  db: Database.Database | null;
  problem: RestoreProblem | null;
}

const LIVE = "published.db";
const STAGING = "published.staging.db";

// Why the file can't be served, or its heartbeat when it can. A file that isn't a database at all
// throws on its first read, which counts as damaged too
function checkFile(file: string): { problem: RestoreProblem } | { heartbeatAt: string } {
  let db: Database.Database | undefined;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    if (db.pragma("integrity_check", { simple: true }) !== "ok") {
      return { problem: "damaged" };
    }
    const version = db.pragma("user_version", { simple: true }) as number;
    if (version !== PUBLISHED_SCHEMA_VERSION) {
      return { problem: version > PUBLISHED_SCHEMA_VERSION ? "newer_schema" : "older_schema" };
    }
    const heartbeatAt = db.prepare<[], string>("SELECT heartbeat_at FROM copy_info").pluck().get();
    return heartbeatAt === undefined ? { problem: "damaged" } : { heartbeatAt };
  } catch {
    return { problem: "damaged" };
  } finally {
    db?.close();
  }
}

/**
 * The copy kept from before a restart, if it still passes the checks, so the owner's view works
 * at once even while the store can't be reached. Its signature was checked when it arrived.
 */
export function openLiveCopy(dataDir: string): LiveCopy {
  const file = join(dataDir, LIVE);
  if (!existsSync(file) || "problem" in checkFile(file)) {
    return { db: null, problem: null };
  }
  return { db: new Database(file, { readonly: true }), problem: null };
}

/**
 * Downloads the newest copy and swaps it in when every check passes. Never throws: a refused copy
 * only sets copy.problem, and the next run tries again. onlineDb is the service's own database,
 * which remembers the newest heartbeat ever accepted, so a restart can't roll back either.
 */
export async function restoreLatest(
  store: ObjectStore,
  publicKey: KeyObject,
  dataDir: string,
  copy: LiveCopy,
  onlineDb: Database.Database,
): Promise<void> {
  let signed: Uint8Array | null;
  try {
    signed = await store.get(PUBLISHED_OBJECT_KEY);
  } catch {
    copy.problem = "unreachable";
    return;
  }
  if (signed === null) {
    // Nothing published yet: the gym PC hasn't been set up for the online extras
    return;
  }

  const signature = signed.subarray(0, SIGNATURE_BYTES);
  const bytes = signed.subarray(SIGNATURE_BYTES);
  if (signed.length <= SIGNATURE_BYTES || !verify(null, bytes, publicKey, signature)) {
    copy.problem = "bad_signature";
    return;
  }

  // Private to the service: 0o600 lets only its own account read the file
  const staging = join(dataDir, STAGING);
  writeFileSync(staging, bytes, { mode: 0o600 });
  const checked = checkFile(staging);
  // An older copy, even one the gym PC really signed, is a replay: someone who can write the
  // publish prefix could use one to bring back an old owner password or old figures (KTD13).
  // Heartbeats are UTC text in one format, so comparing the text compares the times.
  // ponytail: a gym PC clock set back pauses publishing until it passes the last heartbeat; the
  // clock guard (KTD7) already makes the owner fix such a clock
  const accepted = onlineDb
    .prepare<[], string>("SELECT heartbeat_at FROM accepted_copy")
    .pluck()
    .get();
  if ("problem" in checked) {
    rmSync(staging, { force: true });
    copy.problem = checked.problem;
    return;
  }
  if (accepted !== undefined && checked.heartbeatAt <= accepted) {
    rmSync(staging, { force: true });
    // The same copy again is normal: the gym PC hasn't published since, or its internet is down,
    // and "last updated" already shows how old it is. Only an older one gets a notice
    copy.problem = checked.heartbeatAt === accepted ? null : "not_newer";
    return;
  }

  // Remembered before the swap, so a crash in between can only refuse a copy, never accept an
  // older one
  onlineDb
    .prepare(
      "INSERT INTO accepted_copy VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET heartbeat_at = excluded.heartbeat_at",
    )
    .run(checked.heartbeatAt);

  // The swap is synchronous, so no request runs between closing the old copy and opening the new
  // one. The rename replaces the file in one step, so a crash leaves the old copy or the new one,
  // never half of either. Closing first lets Windows rename over the file during development
  copy.db?.close();
  const live = join(dataDir, LIVE);
  renameSync(staging, live);
  copy.db = new Database(live, { readonly: true });
  copy.problem = null;
  // The new copy leaves out members erased on the gym PC, so their send log goes too (U8, U19)
  forgetErasedMembers(onlineDb, copy.db);
}
