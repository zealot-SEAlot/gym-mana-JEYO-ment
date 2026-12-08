import { createPublicKey } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PUBLISHED_OBJECT_KEY, PUBLISHED_SCHEMA_VERSION } from "@jeyos/domain";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openOnlineDatabase } from "./online-db.ts";
import { folderStore, openLiveCopy, publicKeyFrom, restoreLatest } from "./restore-latest.ts";
import type { LiveCopy, ObjectStore } from "./restore-latest.ts";
import { buildCopy, putCopy, testKeys } from "./test-copy.ts";

describe("restoreLatest (U17 step 2)", () => {
  let folder: string;
  let storeFolder: string;
  let dataDir: string;
  let keys: ReturnType<typeof testKeys>;
  let store: ObjectStore;
  let copy: LiveCopy;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-online-"));
    storeFolder = join(folder, "bucket");
    dataDir = join(folder, "data");
    mkdirSync(dataDir);
    keys = testKeys();
    store = folderStore(storeFolder);
    copy = { db: null, problem: null };
  });

  afterEach(() => {
    copy.db?.close();
    rmSync(folder, { recursive: true, force: true });
  });

  const restore = () => restoreLatest(store, keys.publicKey, dataDir, copy);
  const heartbeat = () =>
    copy.db?.prepare<[], string>("SELECT heartbeat_at FROM copy_info").pluck().get();

  it("does nothing while the gym PC hasn't published anything", async () => {
    await restore();

    expect(copy).toEqual({ db: null, problem: null });
  });

  it("swaps in a signed copy, opened read-only, and the next one after it", async () => {
    putCopy(storeFolder, buildCopy({ heartbeatAt: "2026-12-07T08:10:00.000Z" }), keys.privateKey);
    await restore();
    expect(heartbeat()).toBe("2026-12-07T08:10:00.000Z");
    expect(copy.problem).toBeNull();
    expect(() => copy.db!.exec("DELETE FROM members")).toThrow(/readonly/);

    putCopy(storeFolder, buildCopy({ heartbeatAt: "2026-12-07T10:05:00.000Z" }), keys.privateKey);
    await restore();
    expect(heartbeat()).toBe("2026-12-07T10:05:00.000Z");
    // No staging file is left behind
    expect(existsSync(join(dataDir, "published.staging.db"))).toBe(false);
  });

  it("keeps serving the previous copy, with a stale notice, when a newer schema version arrives", async () => {
    putCopy(storeFolder, buildCopy(), keys.privateKey);
    await restore();
    putCopy(
      storeFolder,
      buildCopy({
        heartbeatAt: "2026-12-07T10:05:00.000Z",
        schemaVersion: PUBLISHED_SCHEMA_VERSION + 1,
      }),
      keys.privateKey,
    );

    await restore();

    expect(copy.problem).toBe("newer_schema");
    expect(heartbeat()).toBe("2026-12-07T08:10:00.000Z");

    // An older one is refused too: the service reads only its own version
    putCopy(storeFolder, buildCopy({ schemaVersion: 0 }), keys.privateKey);
    await restore();
    expect(copy.problem).toBe("older_schema");
  });

  it("refuses a copy not signed by the gym PC's key, so a stolen bucket key can't plant one (KTD13)", async () => {
    putCopy(storeFolder, buildCopy(), keys.privateKey);
    await restore();
    putCopy(
      storeFolder,
      buildCopy({ heartbeatAt: "2026-12-07T10:05:00.000Z" }),
      testKeys().privateKey,
    );

    await restore();

    expect(copy.problem).toBe("bad_signature");
    expect(heartbeat()).toBe("2026-12-07T08:10:00.000Z");

    // Too short to hold even a signature
    writeFileSync(join(storeFolder, PUBLISHED_OBJECT_KEY), "short");
    await restore();
    expect(copy.problem).toBe("bad_signature");
  });

  it("refuses a signed file that isn't a sound database", async () => {
    putCopy(storeFolder, Buffer.from("not a database at all, but signed"), keys.privateKey);

    await restore();

    expect(copy).toEqual({ db: null, problem: "damaged" });
  });

  it("says when the store can't be reached, and keeps the copy it has", async () => {
    putCopy(storeFolder, buildCopy(), keys.privateKey);
    await restore();
    const unreachable: ObjectStore = { get: () => Promise.reject(new Error("offline")) };

    await restoreLatest(unreachable, keys.publicKey, dataDir, copy);

    expect(copy.problem).toBe("unreachable");
    expect(heartbeat()).toBe("2026-12-07T08:10:00.000Z");
  });

  it("starts from the last good copy after a restart", async () => {
    putCopy(storeFolder, buildCopy(), keys.privateKey);
    await restore();
    copy.db?.close();

    const reopened = openLiveCopy(dataDir);

    expect(reopened.db?.prepare("SELECT heartbeat_at FROM copy_info").pluck().get()).toBe(
      "2026-12-07T08:10:00.000Z",
    );
    reopened.db?.close();
    copy.db = null;
    expect(openLiveCopy(join(folder, "empty"))).toEqual({ db: null, problem: null });
  });

  it("reads the gym PC's public key from its one line of base64", () => {
    const text = createPublicKey(keys.privateKey)
      .export({ type: "spki", format: "der" })
      .toString("base64");

    expect(publicKeyFrom(`${text}\n`).equals(keys.publicKey)).toBe(true);
  });

  it("leaves the service's own database unchanged when a copy is swapped in (U17 step 5)", async () => {
    const onlineDb: Database.Database = openOnlineDatabase(join(folder, "online.db"));
    onlineDb
      .prepare("INSERT INTO rate_limits VALUES ('sign-in:jeyo', 2, '2026-12-07T08:00:00.000Z')")
      .run();
    const before = onlineDb.serialize();

    putCopy(storeFolder, buildCopy(), keys.privateKey);
    await restore();
    putCopy(storeFolder, buildCopy({ heartbeatAt: "2026-12-07T10:05:00.000Z" }), keys.privateKey);
    await restore();

    expect(onlineDb.serialize().equals(before)).toBe(true);
    expect(onlineDb.prepare("SELECT key FROM rate_limits").pluck().all()).toEqual(["sign-in:jeyo"]);
    onlineDb.close();
  });
});
