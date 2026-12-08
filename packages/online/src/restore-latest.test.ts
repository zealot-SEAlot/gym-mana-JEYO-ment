import { createPublicKey } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PUBLISHED_OBJECT_KEY, PUBLISHED_SCHEMA_VERSION } from "@jeyos/domain";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openOnlineDatabase } from "./online-db.ts";
import {
  folderStore,
  openLiveCopy,
  publicKeyFrom,
  restoreLatest,
  s3Store,
} from "./restore-latest.ts";
import type { LiveCopy, ObjectStore } from "./restore-latest.ts";
import { buildCopy, putCopy, testKeys } from "./test-copy.ts";

const AT_410 = "2026-12-07T08:10:00.000Z";
const AT_605 = "2026-12-07T10:05:00.000Z";

describe("restoreLatest (U17 step 2)", () => {
  let folder: string;
  let storeFolder: string;
  let dataDir: string;
  let keys: ReturnType<typeof testKeys>;
  let store: ObjectStore;
  let copy: LiveCopy;
  let onlineDb: Database.Database;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "jeyos-online-"));
    storeFolder = join(folder, "bucket");
    dataDir = join(folder, "data");
    mkdirSync(dataDir);
    keys = testKeys();
    store = folderStore(storeFolder);
    copy = { db: null, problem: null };
    onlineDb = openOnlineDatabase(join(dataDir, "online.db"));
  });

  afterEach(() => {
    copy.db?.close();
    onlineDb.close();
    rmSync(folder, { recursive: true, force: true });
  });

  const restore = () => restoreLatest(store, keys.publicKey, dataDir, copy, onlineDb);
  const publishes = (heartbeatAt: string) =>
    putCopy(storeFolder, buildCopy({ heartbeatAt }), keys.privateKey);
  const heartbeat = () =>
    copy.db?.prepare<[], string>("SELECT heartbeat_at FROM copy_info").pluck().get();

  it("does nothing while the gym PC hasn't published anything", async () => {
    await restore();

    expect(copy).toEqual({ db: null, problem: null });
  });

  it("swaps in a signed copy, opened read-only, and the next one after it", async () => {
    publishes(AT_410);
    await restore();
    expect(heartbeat()).toBe(AT_410);
    expect(copy.problem).toBeNull();
    expect(() => copy.db!.exec("DELETE FROM members")).toThrow(/readonly/);

    publishes(AT_605);
    await restore();
    expect(heartbeat()).toBe(AT_605);
    // No staging file is left behind
    expect(existsSync(join(dataDir, "published.staging.db"))).toBe(false);
  });

  it("refuses an older copy the gym PC really signed, so nobody can replay an old password hash or old figures", async () => {
    // A copy someone kept from 4:10 PM, and the 6:05 PM one the service already shows
    const old = buildCopy({ heartbeatAt: AT_410, ownerHash: "the old password hash" });
    publishes(AT_605);
    await restore();

    putCopy(storeFolder, old, keys.privateKey);
    await restore();

    expect(copy.problem).toBe("not_newer");
    expect(heartbeat()).toBe(AT_605);
    expect(existsSync(join(dataDir, "published.staging.db"))).toBe(false);
  });

  it("still refuses the older copy after a restart", async () => {
    publishes(AT_605);
    await restore();
    copy.db?.close();
    onlineDb.close();
    // The service restarts, and the kept copy is even gone from its disk
    rmSync(join(dataDir, "published.db"));
    onlineDb = openOnlineDatabase(join(dataDir, "online.db"));
    copy = openLiveCopy(dataDir);
    expect(copy.db).toBeNull();

    publishes(AT_410);
    await restore();

    expect(copy).toEqual({ db: null, problem: "not_newer" });
  });

  it("takes the same copy again as nothing new, without a notice", async () => {
    publishes(AT_410);
    await restore();
    const live = copy.db;

    // The gym PC hasn't published since, or its internet is down
    await restore();

    expect(copy.problem).toBeNull();
    expect(copy.db).toBe(live);
    expect(heartbeat()).toBe(AT_410);
  });

  it("keeps serving the previous copy, with a stale notice, when a newer schema version arrives", async () => {
    publishes(AT_410);
    await restore();
    putCopy(
      storeFolder,
      buildCopy({ heartbeatAt: AT_605, schemaVersion: PUBLISHED_SCHEMA_VERSION + 1 }),
      keys.privateKey,
    );

    await restore();

    expect(copy.problem).toBe("newer_schema");
    expect(heartbeat()).toBe(AT_410);

    // An older one is refused too: the service reads only its own version
    putCopy(storeFolder, buildCopy({ heartbeatAt: AT_605, schemaVersion: 0 }), keys.privateKey);
    await restore();
    expect(copy.problem).toBe("older_schema");
  });

  it("refuses a copy not signed by the gym PC's key, so a stolen bucket key can't plant one (KTD13)", async () => {
    publishes(AT_410);
    await restore();
    putCopy(storeFolder, buildCopy({ heartbeatAt: AT_605 }), testKeys().privateKey);

    await restore();

    expect(copy.problem).toBe("bad_signature");
    expect(heartbeat()).toBe(AT_410);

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
    publishes(AT_410);
    await restore();
    const unreachable: ObjectStore = { get: () => Promise.reject(new Error("offline")) };

    await restoreLatest(unreachable, keys.publicKey, dataDir, copy, onlineDb);

    expect(copy.problem).toBe("unreachable");
    expect(heartbeat()).toBe(AT_410);
  });

  it("starts from the last good copy after a restart", async () => {
    publishes(AT_410);
    await restore();
    copy.db?.close();

    const reopened = openLiveCopy(dataDir);

    expect(reopened.db?.prepare("SELECT heartbeat_at FROM copy_info").pluck().get()).toBe(AT_410);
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

  it("leaves the service's own records unchanged when a copy is swapped in (U17 step 5)", async () => {
    onlineDb
      .prepare("INSERT INTO rate_limits VALUES ('sign-in:jeyo', 2, '2026-12-07T08:00:00.000Z')")
      .run();
    onlineDb
      .prepare("INSERT INTO sessions VALUES (?, 'csrf', 'fingerprint', ?, ?, NULL)")
      .run("a".repeat(64), AT_410, AT_410);
    const records = () => ({
      sessions: onlineDb.prepare("SELECT * FROM sessions").all(),
      rateLimits: onlineDb.prepare("SELECT * FROM rate_limits").all(),
    });
    const before = records();

    publishes(AT_410);
    await restore();
    publishes(AT_605);
    await restore();

    expect(records()).toEqual(before);
    // The only thing a swap writes there is the newest heartbeat it accepted
    expect(onlineDb.prepare("SELECT heartbeat_at FROM accepted_copy").pluck().get()).toBe(AT_605);
  });
});

describe("s3Store (U16 and U17: the host reads the publish prefix)", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const store = s3Store({
    endpoint: "https://s3.example.test",
    region: "auto",
    bucket: "jeyos-backup",
    keyId: "hosted",
    secret: "not-a-real-secret",
  });

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("downloads the copy with a signed request, and says when there is none yet", async () => {
    fetchMock.mockResolvedValueOnce(new Response("signed copy"));
    fetchMock.mockResolvedValueOnce(new Response("<Error/>", { status: 404 }));

    const bytes = await store.get(PUBLISHED_OBJECT_KEY);
    expect(bytes === null ? null : new TextDecoder().decode(bytes)).toBe("signed copy");
    expect(await store.get(PUBLISHED_OBJECT_KEY)).toBeNull();

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`https://s3.example.test/jeyos-backup/${PUBLISHED_OBJECT_KEY}`);
    expect((init?.headers as Record<string, string>)["authorization"]).toMatch(
      /^AWS4-HMAC-SHA256 Credential=hosted\//,
    );
  });

  it("fails when the bucket refuses, so the last good copy keeps serving", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<Error/>", { status: 403 }));

    await expect(store.get(PUBLISHED_OBJECT_KEY)).rejects.toThrow(
      "The bucket refused GET publish/published-copy: 403",
    );
  });
});
